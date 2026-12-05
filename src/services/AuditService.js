/**
 * AuditService - Centralized audit logging and session tracking
 *
 * Provides:
 * - Session creation and management
 * - Audit log entries for security events
 * - Login attempt tracking
 */

import crypto from 'crypto';
import { Logger } from '../utils/logger.js';

const logger = new Logger('AuditService');

let db = null;
let collectionsInitialized = false;

/**
 * Initialize the audit service with database connection
 */
export async function initAuditService(database) {
  db = database;
  await ensureCollections();
}

/**
 * Ensure audit collections exist
 */
async function ensureCollections() {
  if (collectionsInitialized || !db) return;

  const collections = ['user_sessions', 'audit_log', 'login_attempts'];

  for (const name of collections) {
    try {
      const collection = db.collection(name);
      const exists = await collection.exists();
      if (!exists) {
        await db.createCollection(name);
        logger.info(`Created collection: ${name}`);
      }
    } catch (error) {
      // Collection might already exist
      logger.debug(`Collection ${name} check:`, error.message);
    }
  }

  // Create indexes
  try {
    const sessions = db.collection('user_sessions');
    await sessions.ensureIndex({ type: 'hash', fields: ['userId'] });
    await sessions.ensureIndex({ type: 'hash', fields: ['sessionId'], unique: true });
    await sessions.ensureIndex({ type: 'skiplist', fields: ['expiresAt'] });

    const audit = db.collection('audit_log');
    await audit.ensureIndex({ type: 'hash', fields: ['userId'] });
    await audit.ensureIndex({ type: 'hash', fields: ['eventType'] });
    await audit.ensureIndex({ type: 'skiplist', fields: ['timestamp'] });

    const attempts = db.collection('login_attempts');
    await attempts.ensureIndex({ type: 'hash', fields: ['userId'] });
    await attempts.ensureIndex({ type: 'hash', fields: ['ipAddress'] });
    await attempts.ensureIndex({ type: 'skiplist', fields: ['timestamp'] });
  } catch (error) {
    logger.debug('Index creation:', error.message);
  }

  collectionsInitialized = true;
}

/**
 * Create a new session for a user
 */
export async function createSession(userId, context = {}) {
  if (!db) {
    logger.warn('AuditService not initialized - skipping session creation');
    return null;
  }

  await ensureCollections();

  const sessionId = crypto.randomBytes(32).toString('hex');
  const now = new Date();
  const expiresAt = new Date(now.getTime() + 24 * 60 * 60 * 1000); // 24 hours

  const session = {
    sessionId,
    userId,
    orgId: context.orgId,
    status: 'active',
    ipAddress: context.ipAddress || context.ip,
    userAgent: context.userAgent,
    createdAt: now.toISOString(),
    lastActivity: now.toISOString(),
    expiresAt: expiresAt.toISOString()
  };

  try {
    const collection = db.collection('user_sessions');
    await collection.save(session);
    logger.debug('Session created', { sessionId, userId });
    return sessionId;
  } catch (error) {
    logger.error('Failed to create session:', error);
    return null;
  }
}

/**
 * Update session last activity
 */
export async function updateSessionActivity(sessionId) {
  if (!db) return;

  try {
    await db.query(`
      FOR s IN user_sessions
      FILTER s.sessionId == @sessionId
      UPDATE s WITH { lastActivity: @now } IN user_sessions
    `, { sessionId, now: new Date().toISOString() });
  } catch (error) {
    logger.debug('Session activity update failed:', error.message);
  }
}

/**
 * End a session (logout)
 */
export async function endSession(sessionId) {
  if (!db) return;

  try {
    await db.query(`
      FOR s IN user_sessions
      FILTER s.sessionId == @sessionId
      UPDATE s WITH { status: 'ended', endedAt: @now } IN user_sessions
    `, { sessionId, now: new Date().toISOString() });

    logger.debug('Session ended', { sessionId });
  } catch (error) {
    logger.debug('Session end failed:', error.message);
  }
}

/**
 * Log an audit event
 */
export async function logAuditEvent(eventType, data = {}) {
  if (!db) {
    logger.warn('AuditService not initialized - skipping audit log');
    return;
  }

  await ensureCollections();

  const event = {
    eventType,
    userId: data.userId,
    username: data.username,
    actor: data.actor || data.username,
    ipAddress: data.ipAddress || data.ip,
    userAgent: data.userAgent,
    orgId: data.orgId,
    sessionId: data.sessionId,
    details: data.details || {},
    status: data.status || 'success',
    timestamp: new Date().toISOString()
  };

  try {
    const collection = db.collection('audit_log');
    await collection.save(event);
    logger.debug('Audit event logged', { eventType, userId: data.userId });
  } catch (error) {
    logger.error('Failed to log audit event:', error);
  }
}

/**
 * Log a login attempt
 */
export async function logLoginAttempt(data = {}) {
  if (!db) {
    logger.warn('AuditService not initialized - skipping login attempt log');
    return;
  }

  await ensureCollections();

  const attempt = {
    userId: data.userId,
    username: data.username,
    success: data.success,
    ipAddress: data.ipAddress || data.ip,
    userAgent: data.userAgent,
    orgId: data.orgId,
    failureReason: data.failureReason,
    timestamp: new Date().toISOString()
  };

  try {
    const collection = db.collection('login_attempts');
    await collection.save(attempt);

    // Also log to audit log
    await logAuditEvent(data.success ? 'login_success' : 'login_failed', {
      ...data,
      details: { failureReason: data.failureReason }
    });
  } catch (error) {
    logger.error('Failed to log login attempt:', error);
  }
}

/**
 * Log password change event
 */
export async function logPasswordChange(userId, data = {}) {
  await logAuditEvent('password_changed', {
    userId,
    ...data,
    details: {
      method: data.method || 'user_change',
      resetBy: data.resetBy
    }
  });
}

/**
 * Log password reset event
 */
export async function logPasswordReset(userId, data = {}) {
  await logAuditEvent('password_reset', {
    userId,
    ...data,
    details: {
      method: data.method || 'email_reset',
      resetBy: data.resetBy
    }
  });
}

/**
 * Log user creation event
 */
export async function logUserCreated(userId, data = {}) {
  await logAuditEvent('user_created', {
    userId,
    ...data,
    details: {
      createdBy: data.createdBy || 'self_registration',
      role: data.role
    }
  });
}

/**
 * Get active sessions for a user
 */
export async function getUserSessions(userId) {
  if (!db) return [];

  try {
    const cursor = await db.query(`
      FOR s IN user_sessions
      FILTER s.userId == @userId AND s.status == 'active' AND s.expiresAt > @now
      SORT s.createdAt DESC
      RETURN s
    `, { userId, now: new Date().toISOString() });

    return await cursor.all();
  } catch (error) {
    logger.debug('Failed to get user sessions:', error.message);
    return [];
  }
}

export default {
  initAuditService,
  createSession,
  updateSessionActivity,
  endSession,
  logAuditEvent,
  logLoginAttempt,
  logPasswordChange,
  logPasswordReset,
  logUserCreated,
  getUserSessions
};
