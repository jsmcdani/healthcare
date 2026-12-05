/**
 * Session Management and Audit Log Tools for Claude Admin Agent
 *
 * Provides:
 * - Active session viewing and management
 * - Session revocation (kill sessions)
 * - Audit log viewing for security events
 * - Login attempt monitoring
 */

export const sessionAuditTools = [
  // ==========================================
  // SESSION MANAGEMENT TOOLS
  // ==========================================

  {
    name: 'list_active_sessions',
    description: 'List all active user sessions across the platform or for a specific user/organization.',
    input_schema: {
      type: 'object',
      properties: {
        userId: {
          type: 'string',
          description: 'Filter by user ID'
        },
        username: {
          type: 'string',
          description: 'Filter by username'
        },
        orgId: {
          type: 'string',
          description: 'Filter by organization ID'
        },
        limit: {
          type: 'number',
          description: 'Maximum sessions to return. Default is 50.'
        }
      }
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      // Ensure collection exists
      try {
        const collection = db.collection('user_sessions');
        await collection.get();
      } catch (e) {
        return {
          success: true,
          count: 0,
          sessions: [],
          message: 'No active sessions (session tracking not yet initialized)'
        };
      }

      let filters = ['s.status == "active"', 's.expiresAt > @now'];
      let bindVars = { now: new Date().toISOString() };

      if (input.userId) {
        filters.push('s.userId == @userId');
        bindVars.userId = input.userId;
      }

      if (input.username) {
        // Look up user first
        const userCursor = await db.query('FOR u IN users FILTER u.username == @username RETURN u._key', { username: input.username });
        const users = await userCursor.all();
        if (users.length > 0) {
          filters.push('s.userId == @userId');
          bindVars.userId = users[0];
        }
      }

      if (input.orgId) {
        filters.push('s.orgId == @orgId');
        bindVars.orgId = input.orgId;
      }

      const limit = input.limit || 50;

      const query = `
        FOR s IN user_sessions
        FILTER ${filters.join(' AND ')}
        SORT s.createdAt DESC
        LIMIT ${limit}
        LET user = FIRST(FOR u IN users FILTER u._key == s.userId RETURN u)
        RETURN {
          sessionId: s.sessionId,
          userId: s.userId,
          username: user.username,
          email: user.email,
          orgId: s.orgId,
          ipAddress: s.ipAddress,
          userAgent: s.userAgent,
          createdAt: s.createdAt,
          lastActivity: s.lastActivity,
          expiresAt: s.expiresAt
        }
      `;

      const cursor = await db.query(query, bindVars);
      const sessions = await cursor.all();

      return {
        success: true,
        count: sessions.length,
        sessions: sessions
      };
    }
  },

  {
    name: 'get_user_sessions',
    description: 'Get all sessions (active and recent) for a specific user.',
    input_schema: {
      type: 'object',
      properties: {
        userId: {
          type: 'string',
          description: 'User ID'
        },
        username: {
          type: 'string',
          description: 'Username (alternative to userId)'
        },
        email: {
          type: 'string',
          description: 'Email (alternative to userId)'
        },
        includeExpired: {
          type: 'boolean',
          description: 'Include expired sessions. Default is false.'
        }
      }
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      // Find user
      let userId;
      if (input.userId) {
        userId = input.userId;
      } else if (input.username) {
        const cursor = await db.query('FOR u IN users FILTER u.username == @username RETURN u._key', { username: input.username });
        const users = await cursor.all();
        if (users.length === 0) return { success: false, error: 'User not found' };
        userId = users[0];
      } else if (input.email) {
        const cursor = await db.query('FOR u IN users FILTER u.email == @email RETURN u._key', { email: input.email });
        const users = await cursor.all();
        if (users.length === 0) return { success: false, error: 'User not found' };
        userId = users[0];
      } else {
        return { success: false, error: 'Must provide userId, username, or email' };
      }

      // Check if collection exists
      try {
        const collection = db.collection('user_sessions');
        await collection.get();
      } catch (e) {
        return {
          success: true,
          userId: userId,
          activeSessions: 0,
          sessions: [],
          message: 'No sessions found (session tracking not yet initialized)'
        };
      }

      let filters = ['s.userId == @userId'];
      let bindVars = { userId };

      if (!input.includeExpired) {
        filters.push('s.expiresAt > @now');
        bindVars.now = new Date().toISOString();
      }

      const query = `
        FOR s IN user_sessions
        FILTER ${filters.join(' AND ')}
        SORT s.createdAt DESC
        LIMIT 20
        RETURN {
          sessionId: s.sessionId,
          status: s.status,
          ipAddress: s.ipAddress,
          userAgent: s.userAgent,
          location: s.location,
          createdAt: s.createdAt,
          lastActivity: s.lastActivity,
          expiresAt: s.expiresAt,
          isExpired: s.expiresAt < DATE_ISO8601(DATE_NOW()),
          isActive: s.status == "active" AND s.expiresAt > DATE_ISO8601(DATE_NOW())
        }
      `;

      const cursor = await db.query(query, bindVars);
      const sessions = await cursor.all();

      const activeSessions = sessions.filter(s => s.isActive).length;

      return {
        success: true,
        userId: userId,
        activeSessions: activeSessions,
        totalSessions: sessions.length,
        sessions: sessions
      };
    }
  },

  {
    name: 'revoke_session',
    description: 'Revoke/kill a specific user session by session ID.',
    input_schema: {
      type: 'object',
      properties: {
        sessionId: {
          type: 'string',
          description: 'Session ID to revoke'
        },
        reason: {
          type: 'string',
          description: 'Reason for revocation (for audit log)'
        }
      },
      required: ['sessionId']
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      // Check if collection exists
      try {
        const collection = db.collection('user_sessions');
        await collection.get();
      } catch (e) {
        return { success: false, error: 'Session tracking not initialized' };
      }

      // Find session
      const cursor = await db.query('FOR s IN user_sessions FILTER s.sessionId == @sessionId RETURN s', { sessionId: input.sessionId });
      const sessions = await cursor.all();

      if (sessions.length === 0) {
        return { success: false, error: 'Session not found' };
      }

      const session = sessions[0];

      // Update session status
      await db.query(`
        FOR s IN user_sessions
        FILTER s.sessionId == @sessionId
        UPDATE s WITH {
          status: 'revoked',
          revokedAt: @now,
          revokedBy: @actor,
          revokeReason: @reason
        } IN user_sessions
      `, {
        sessionId: input.sessionId,
        now: new Date().toISOString(),
        actor: input._actor || 'admin-agent',
        reason: input.reason || 'Admin revocation'
      });

      // Log audit event
      await logAuditEvent(db, {
        eventType: 'session_revoked',
        userId: session.userId,
        sessionId: input.sessionId,
        actor: input._actor || 'admin-agent',
        reason: input.reason,
        ipAddress: session.ipAddress
      });

      return {
        success: true,
        message: `Session ${input.sessionId} has been revoked`,
        session: {
          sessionId: input.sessionId,
          userId: session.userId,
          wasActive: session.status === 'active'
        }
      };
    }
  },

  {
    name: 'revoke_all_user_sessions',
    description: 'Revoke all active sessions for a user (force logout everywhere).',
    input_schema: {
      type: 'object',
      properties: {
        userId: {
          type: 'string',
          description: 'User ID'
        },
        username: {
          type: 'string',
          description: 'Username (alternative to userId)'
        },
        reason: {
          type: 'string',
          description: 'Reason for revocation'
        },
        confirm: {
          type: 'boolean',
          description: 'Must be true to confirm'
        }
      },
      required: ['confirm']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Confirmation required. Set confirm: true to revoke all sessions.',
          warning: 'This will log the user out of all devices immediately.'
        };
      }

      const db = orchestrator.arango.db;

      // Find user
      let userId;
      if (input.userId) {
        userId = input.userId;
      } else if (input.username) {
        const cursor = await db.query('FOR u IN users FILTER u.username == @username RETURN u._key', { username: input.username });
        const users = await cursor.all();
        if (users.length === 0) return { success: false, error: 'User not found' };
        userId = users[0];
      } else {
        return { success: false, error: 'Must provide userId or username' };
      }

      // Check if collection exists
      try {
        const collection = db.collection('user_sessions');
        await collection.get();
      } catch (e) {
        return { success: true, revokedCount: 0, message: 'No sessions to revoke' };
      }

      // Count active sessions
      const countCursor = await db.query(`
        FOR s IN user_sessions
        FILTER s.userId == @userId AND s.status == 'active'
        RETURN 1
      `, { userId });
      const activeCount = (await countCursor.all()).length;

      // Revoke all
      await db.query(`
        FOR s IN user_sessions
        FILTER s.userId == @userId AND s.status == 'active'
        UPDATE s WITH {
          status: 'revoked',
          revokedAt: @now,
          revokedBy: @actor,
          revokeReason: @reason
        } IN user_sessions
      `, {
        userId,
        now: new Date().toISOString(),
        actor: input._actor || 'admin-agent',
        reason: input.reason || 'Admin bulk revocation'
      });

      // Log audit event
      await logAuditEvent(db, {
        eventType: 'all_sessions_revoked',
        userId: userId,
        actor: input._actor || 'admin-agent',
        reason: input.reason,
        sessionsRevoked: activeCount
      });

      return {
        success: true,
        message: `All sessions for user have been revoked`,
        revokedCount: activeCount,
        userId: userId
      };
    }
  },

  // ==========================================
  // AUDIT LOG TOOLS
  // ==========================================

  {
    name: 'view_audit_log',
    description: 'View security audit log entries. Shows login attempts, password changes, session events, and admin actions.',
    input_schema: {
      type: 'object',
      properties: {
        userId: {
          type: 'string',
          description: 'Filter by user ID'
        },
        username: {
          type: 'string',
          description: 'Filter by username'
        },
        eventType: {
          type: 'string',
          enum: ['login_success', 'login_failed', 'logout', 'password_changed', 'password_reset', 'session_revoked', 'user_created', 'user_updated', 'user_deleted', 'all'],
          description: 'Filter by event type. Default is "all".'
        },
        startDate: {
          type: 'string',
          description: 'Start date (ISO format). Default is last 7 days.'
        },
        endDate: {
          type: 'string',
          description: 'End date (ISO format). Default is now.'
        },
        limit: {
          type: 'number',
          description: 'Maximum entries to return. Default is 50.'
        }
      }
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      // Check if collection exists
      try {
        const collection = db.collection('audit_log');
        await collection.get();
      } catch (e) {
        // Try admin_audit_log as fallback
        try {
          const collection = db.collection('admin_audit_log');
          await collection.get();
        } catch (e2) {
          return {
            success: true,
            count: 0,
            events: [],
            message: 'No audit log entries (audit logging not yet initialized)'
          };
        }
      }

      let filters = [];
      let bindVars = {};

      // Date range
      const endDate = input.endDate || new Date().toISOString();
      const startDate = input.startDate || new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();

      filters.push('a.timestamp >= @startDate');
      filters.push('a.timestamp <= @endDate');
      bindVars.startDate = startDate;
      bindVars.endDate = endDate;

      if (input.userId) {
        filters.push('a.userId == @userId');
        bindVars.userId = input.userId;
      }

      if (input.username) {
        const cursor = await db.query('FOR u IN users FILTER u.username == @username RETURN u._key', { username: input.username });
        const users = await cursor.all();
        if (users.length > 0) {
          filters.push('a.userId == @userId');
          bindVars.userId = users[0];
        }
      }

      if (input.eventType && input.eventType !== 'all') {
        filters.push('a.eventType == @eventType');
        bindVars.eventType = input.eventType;
      }

      const limit = input.limit || 50;

      // Try both collection names
      let collectionName = 'audit_log';
      try {
        await db.collection('audit_log').get();
      } catch (e) {
        collectionName = 'admin_audit_log';
      }

      const query = `
        FOR a IN ${collectionName}
        FILTER ${filters.join(' AND ')}
        SORT a.timestamp DESC
        LIMIT ${limit}
        LET user = FIRST(FOR u IN users FILTER u._key == a.userId RETURN u)
        RETURN {
          id: a._key,
          eventType: a.eventType || a.action,
          userId: a.userId,
          username: user.username,
          actor: a.actor,
          ipAddress: a.ipAddress,
          userAgent: a.userAgent,
          details: a.details || a.metadata,
          status: a.status,
          timestamp: a.timestamp
        }
      `;

      const cursor = await db.query(query, bindVars);
      const events = await cursor.all();

      return {
        success: true,
        count: events.length,
        dateRange: { start: startDate, end: endDate },
        events: events
      };
    }
  },

  {
    name: 'view_login_attempts',
    description: 'View login attempts for a user or across the platform. Shows both successful and failed attempts.',
    input_schema: {
      type: 'object',
      properties: {
        userId: {
          type: 'string',
          description: 'Filter by user ID'
        },
        username: {
          type: 'string',
          description: 'Filter by username'
        },
        status: {
          type: 'string',
          enum: ['success', 'failed', 'all'],
          description: 'Filter by attempt status. Default is "all".'
        },
        hours: {
          type: 'number',
          description: 'Look back this many hours. Default is 24.'
        },
        limit: {
          type: 'number',
          description: 'Maximum entries to return. Default is 50.'
        }
      }
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      // Check both possible collections
      let collectionName = null;
      for (const name of ['login_attempts', 'audit_log', 'admin_audit_log']) {
        try {
          await db.collection(name).get();
          collectionName = name;
          break;
        } catch (e) {
          continue;
        }
      }

      if (!collectionName) {
        return {
          success: true,
          count: 0,
          attempts: [],
          message: 'No login attempts recorded yet'
        };
      }

      const hours = input.hours || 24;
      const startTime = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

      let filters = ['a.timestamp >= @startTime'];
      let bindVars = { startTime };

      // Add event type filter for audit_log collections
      if (collectionName !== 'login_attempts') {
        filters.push('(a.eventType IN ["login_success", "login_failed"] OR a.action IN ["login_success", "login_failed"])');
      }

      if (input.userId) {
        filters.push('a.userId == @userId');
        bindVars.userId = input.userId;
      }

      if (input.username) {
        const cursor = await db.query('FOR u IN users FILTER u.username == @username RETURN u._key', { username: input.username });
        const users = await cursor.all();
        if (users.length > 0) {
          filters.push('a.userId == @userId');
          bindVars.userId = users[0];
        }
      }

      if (input.status && input.status !== 'all') {
        if (collectionName === 'login_attempts') {
          filters.push('a.success == @success');
          bindVars.success = input.status === 'success';
        } else {
          const eventType = input.status === 'success' ? 'login_success' : 'login_failed';
          filters.push('(a.eventType == @eventType OR a.action == @eventType)');
          bindVars.eventType = eventType;
        }
      }

      const limit = input.limit || 50;

      const query = `
        FOR a IN ${collectionName}
        FILTER ${filters.join(' AND ')}
        SORT a.timestamp DESC
        LIMIT ${limit}
        LET user = FIRST(FOR u IN users FILTER u._key == a.userId OR u.username == a.username RETURN u)
        RETURN {
          userId: a.userId,
          username: a.username || user.username,
          success: a.success != null ? a.success : (a.eventType == "login_success" OR a.action == "login_success"),
          ipAddress: a.ipAddress,
          userAgent: a.userAgent,
          failureReason: a.failureReason || a.details.reason,
          timestamp: a.timestamp
        }
      `;

      const cursor = await db.query(query, bindVars);
      const attempts = await cursor.all();

      const successCount = attempts.filter(a => a.success).length;
      const failedCount = attempts.filter(a => !a.success).length;

      return {
        success: true,
        count: attempts.length,
        successCount: successCount,
        failedCount: failedCount,
        timeRange: `Last ${hours} hours`,
        attempts: attempts
      };
    }
  },

  {
    name: 'get_security_summary',
    description: 'Get a security summary including active sessions, recent login failures, locked accounts, and suspicious activity.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Filter by organization ID'
        },
        hours: {
          type: 'number',
          description: 'Look back this many hours. Default is 24.'
        }
      }
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;
      const hours = input.hours || 24;
      const startTime = new Date(Date.now() - hours * 60 * 60 * 1000).toISOString();

      const summary = {
        timeRange: `Last ${hours} hours`,
        activeSessions: 0,
        totalUsers: 0,
        lockedAccounts: [],
        recentFailedLogins: 0,
        suspiciousActivity: []
      };

      // Get total users
      let userFilter = '';
      let userBindVars = {};
      if (input.orgId) {
        userFilter = 'FILTER u.orgId == @orgId';
        userBindVars.orgId = input.orgId;
      }

      const userCountCursor = await db.query(`
        FOR u IN users ${userFilter} RETURN 1
      `, userBindVars);
      summary.totalUsers = (await userCountCursor.all()).length;

      // Get locked accounts
      const lockedCursor = await db.query(`
        FOR u IN users
        FILTER u.loginAttempts >= 5 OR u.status == 'locked'
        ${input.orgId ? 'FILTER u.orgId == @orgId' : ''}
        RETURN { userId: u._key, username: u.username, email: u.email, attempts: u.loginAttempts }
      `, input.orgId ? { orgId: input.orgId } : {});
      summary.lockedAccounts = await lockedCursor.all();

      // Try to get active sessions count
      try {
        const sessionCursor = await db.query(`
          FOR s IN user_sessions
          FILTER s.status == 'active' AND s.expiresAt > @now
          ${input.orgId ? 'FILTER s.orgId == @orgId' : ''}
          RETURN 1
        `, { now: new Date().toISOString(), ...(input.orgId ? { orgId: input.orgId } : {}) });
        summary.activeSessions = (await sessionCursor.all()).length;
      } catch (e) {
        // Collection doesn't exist
      }

      // Try to get failed login count
      for (const collName of ['login_attempts', 'audit_log', 'admin_audit_log']) {
        try {
          const coll = db.collection(collName);
          await coll.get();

          let failFilter = collName === 'login_attempts'
            ? 'a.success == false'
            : '(a.eventType == "login_failed" OR a.action == "login_failed")';

          const failedCursor = await db.query(`
            FOR a IN ${collName}
            FILTER a.timestamp >= @startTime AND ${failFilter}
            RETURN 1
          `, { startTime });
          summary.recentFailedLogins = (await failedCursor.all()).length;
          break;
        } catch (e) {
          continue;
        }
      }

      // Check for suspicious patterns (multiple failed logins from same IP)
      for (const collName of ['login_attempts', 'audit_log', 'admin_audit_log']) {
        try {
          const coll = db.collection(collName);
          await coll.get();

          let failFilter = collName === 'login_attempts'
            ? 'a.success == false'
            : '(a.eventType == "login_failed" OR a.action == "login_failed")';

          const suspiciousCursor = await db.query(`
            FOR a IN ${collName}
            FILTER a.timestamp >= @startTime AND ${failFilter} AND a.ipAddress != null
            COLLECT ip = a.ipAddress WITH COUNT INTO attempts
            FILTER attempts >= 5
            SORT attempts DESC
            LIMIT 10
            RETURN { ipAddress: ip, failedAttempts: attempts, alert: "Multiple failed logins" }
          `, { startTime });
          summary.suspiciousActivity = await suspiciousCursor.all();
          break;
        } catch (e) {
          continue;
        }
      }

      return {
        success: true,
        summary: summary
      };
    }
  }
];

// Helper function to log audit events
async function logAuditEvent(db, event) {
  const auditEntry = {
    ...event,
    timestamp: new Date().toISOString()
  };

  // Try both collection names
  for (const collName of ['audit_log', 'admin_audit_log']) {
    try {
      const collection = db.collection(collName);
      await collection.save(auditEntry);
      return;
    } catch (e) {
      continue;
    }
  }

  // If no collection exists, try to create one
  try {
    await db.createCollection('audit_log');
    const collection = db.collection('audit_log');
    await collection.save(auditEntry);
  } catch (e) {
    console.warn('Could not log audit event:', e.message);
  }
}

export default sessionAuditTools;
