// services/SessionManager.js
import { Logger } from '../utils/logger.js';
import { AppError, ValidationError, AuthenticationError } from '../utils/errors.js';
import crypto from 'crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';

export class SessionManager {
  constructor(config = {}) {
    this.logger = new Logger('SessionManager');
    this.config = {
      sessionTTL: config.sessionTTL || 3600, // 1 hour
      refreshTokenTTL: config.refreshTokenTTL || 604800, // 7 days
      maxSessionsPerUser: config.maxSessionsPerUser || 5,
      cleanupInterval: config.cleanupInterval || 300000, // 5 minutes
      jwtSecret: config.jwtSecret || 'change-this-secret',
      jwtAlgorithm: config.jwtAlgorithm || 'HS256',
      sessionIdLength: config.sessionIdLength || 32,
      lockoutThreshold: config.lockoutThreshold || 5,
      lockoutDuration: config.lockoutDuration || 900000, // 15 minutes
      ...config
    };
    
    this.cache = null;
    this.store = null;
    this.batchAnalytics = null;
    this.activeSessions = new Map();
    this.userSessions = new Map(); // userId -> Set of sessionIds
    this.loginAttempts = new Map(); // userId -> attempt data
    this.cleanupTimer = null;
  }
  
  async initialize(dependencies) {
    this.cache = dependencies.cache;
    this.store = dependencies.store;
    this.batchAnalytics = dependencies.batchAnalytics;
    
    if (!this.store) {
      throw new AppError('Storage dependency required', 500, 'MISSING_DEPENDENCY');
    }
    
    await this.setupCollections();
    await this.loadActiveSessions();
    this.startCleanupTimer();
    
    this.logger.info('SessionManager initialized', {
      sessionTTL: this.config.sessionTTL,
      maxSessionsPerUser: this.config.maxSessionsPerUser
    });
  }
  
  async setupCollections() {
    const collections = [
      'user_sessions',
      'refresh_tokens',
      'login_attempts',
      'session_events'
    ];
    
    for (const collection of collections) {
      try {
        await this.store.createCollection(collection);
        await this.store.createIndex(collection, ['userId']);
        await this.store.createIndex(collection, ['sessionId']);
        await this.store.createIndex(collection, ['expiresAt']);
        await this.store.createIndex(collection, ['timestamp']);
      } catch (error) {
        this.logger.warn(`Collection ${collection} may already exist:`, error);
      }
    }
  }
  
  async loadActiveSessions() {
    try {
      const now = new Date();
      const activeSessions = await this.store.find('user_sessions', {
        expiresAt: { $gt: now.toISOString() },
        status: 'active'
      });
      
      for (const session of activeSessions) {
        this.activeSessions.set(session.sessionId, session);
        
        // Build user sessions map
        if (!this.userSessions.has(session.userId)) {
          this.userSessions.set(session.userId, new Set());
        }
        this.userSessions.get(session.userId).add(session.sessionId);
      }
      
      this.logger.info(`Loaded ${activeSessions.length} active sessions`);
      
    } catch (error) {
      this.logger.error('Failed to load active sessions:', error);
    }
  }
  
  async authenticateUser(credentials, context = {}) {
    const { username, password, orgId } = credentials;
    const clientInfo = this.extractClientInfo(context);
    
    this.validateCredentials(credentials);
    
    // Check lockout status
    await this.checkUserLockout(username);
    
    try {
      // Authenticate user (this would integrate with your user store)
      const user = await this.verifyUserCredentials(username, password, orgId);
      
      if (!user) {
        await this.recordFailedLogin(username, 'invalid_credentials', clientInfo);
        throw new AuthenticationError('Invalid username or password');
      }
      
      // Check if user is active
      if (user.status !== 'active') {
        await this.recordFailedLogin(username, 'inactive_user', clientInfo);
        throw new AuthenticationError('User account is not active');
      }
      
      // Check org membership
      if (orgId && !user.organizations?.includes(orgId)) {
        await this.recordFailedLogin(username, 'org_access_denied', clientInfo);
        throw new AuthenticationError('User does not have access to this organization');
      }
      
      // Reset failed login attempts
      this.loginAttempts.delete(username);
      
      // Create session
      const session = await this.createSession(user, orgId, clientInfo);
      
      await this.recordSuccessfulLogin(user.userId, session.sessionId, clientInfo);
      
      return {
        user: this.sanitizeUser(user),
        session: {
          sessionId: session.sessionId,
          token: session.token,
          expiresAt: session.expiresAt
        },
        refreshToken: session.refreshToken
      };
      
    } catch (error) {
      if (error instanceof AuthenticationError) {
        throw error;
      }
      
      await this.recordFailedLogin(username, 'authentication_error', clientInfo);
      throw new AuthenticationError('Authentication failed');
    }
  }
  
  async createSession(user, orgId, clientInfo = {}) {
    const sessionId = this.generateSessionId();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + this.config.sessionTTL * 1000);
    
    // Check session limits
    await this.enforceSessionLimits(user.userId);
    
    // Create JWT token
    const tokenPayload = {
      sessionId,
      userId: user.userId,
      username: user.username,
      orgId: orgId || user.defaultOrgId,
      permissions: user.permissions || [],
      iat: Math.floor(now.getTime() / 1000),
      exp: Math.floor(expiresAt.getTime() / 1000)
    };
    
    const token = jwt.sign(tokenPayload, this.config.jwtSecret, {
      algorithm: this.config.jwtAlgorithm
    });
    
    // Create refresh token
    const refreshToken = await this.createRefreshToken(sessionId, user.userId);
    
    const session = {
      sessionId,
      userId: user.userId,
      username: user.username,
      orgId: orgId || user.defaultOrgId,
      token,
      refreshToken: refreshToken.token,
      createdAt: now.toISOString(),
      expiresAt: expiresAt.toISOString(),
      lastActivity: now.toISOString(),
      status: 'active',
      clientInfo: {
        userAgent: clientInfo.userAgent || '',
        ipAddress: clientInfo.ipAddress || '',
        platform: clientInfo.platform || 'unknown'
      },
      activityCount: 0
    };
    
    // Store in memory
    this.activeSessions.set(sessionId, session);
    
    // Track user sessions
    if (!this.userSessions.has(user.userId)) {
      this.userSessions.set(user.userId, new Set());
    }
    this.userSessions.get(user.userId).add(sessionId);
    
    // Persist to storage
    await this.store.insert('user_sessions', session);
    
    // Cache for quick access
    if (this.cache) {
      await this.cache.setJSON(
        `session:${sessionId}`,
        session,
        this.config.sessionTTL
      );
    }
    
    await this.recordSessionEvent('session_created', sessionId, {
      userId: user.userId,
      orgId: session.orgId,
      clientInfo: session.clientInfo
    });
    
    this.logger.info(`Session created for user: ${user.username}`, {
      sessionId,
      userId: user.userId,
      orgId: session.orgId,
      expiresAt: session.expiresAt
    });
    
    return session;
  }
  
  async createRefreshToken(sessionId, userId) {
    const tokenId = crypto.randomUUID();
    const token = crypto.randomBytes(32).toString('hex');
    const hashedToken = await bcrypt.hash(token, 10);
    
    const refreshToken = {
      tokenId,
      sessionId,
      userId,
      hashedToken,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + this.config.refreshTokenTTL * 1000).toISOString(),
      used: false
    };
    
    await this.store.insert('refresh_tokens', refreshToken);
    
    return {
      tokenId,
      token,
      expiresAt: refreshToken.expiresAt
    };
  }
  
  async validateSession(sessionId) {
    if (!sessionId) {
      throw new ValidationError('Session ID is required');
    }
    
    // Check memory cache first
    let session = this.activeSessions.get(sessionId);
    
    // Check Redis cache if not in memory
    if (!session && this.cache) {
      session = await this.cache.getJSON(`session:${sessionId}`);
      if (session) {
        this.activeSessions.set(sessionId, session);
      }
    }
    
    // Check database if not in cache
    if (!session) {
      const sessions = await this.store.find('user_sessions', {
        sessionId,
        status: 'active'
      });
      
      if (sessions.length > 0) {
        session = sessions[0];
        this.activeSessions.set(sessionId, session);
      }
    }
    
    if (!session) {
      throw new AuthenticationError('Invalid session');
    }
    
    // Check expiration
    const now = new Date();
    const expiresAt = new Date(session.expiresAt);
    
    if (now > expiresAt) {
      await this.expireSession(sessionId, 'expired');
      throw new AuthenticationError('Session expired');
    }
    
    return session;
  }
  
  async validateToken(token) {
    try {
      const decoded = jwt.verify(token, this.config.jwtSecret, {
        algorithms: [this.config.jwtAlgorithm]
      });
      
      // Validate session still exists
      const session = await this.validateSession(decoded.sessionId);
      
      return {
        valid: true,
        session,
        decoded
      };
      
    } catch (error) {
      if (error.name === 'TokenExpiredError') {
        throw new AuthenticationError('Token expired');
      } else if (error.name === 'JsonWebTokenError') {
        throw new AuthenticationError('Invalid token');
      }
      
      throw error;
    }
  }
  
  async refreshSession(refreshToken) {
    if (!refreshToken) {
      throw new ValidationError('Refresh token is required');
    }
    
    // Find refresh token in database
    const tokens = await this.store.find('refresh_tokens', {
      used: false,
      expiresAt: { $gt: new Date().toISOString() }
    });
    
    let validToken = null;
    
    // Check each token (hash comparison)
    for (const storedToken of tokens) {
      const isValid = await bcrypt.compare(refreshToken, storedToken.hashedToken);
      if (isValid) {
        validToken = storedToken;
        break;
      }
    }
    
    if (!validToken) {
      throw new AuthenticationError('Invalid or expired refresh token');
    }
    
    // Mark token as used
    await this.store.update('refresh_tokens',
      { tokenId: validToken.tokenId },
      { used: true, usedAt: new Date().toISOString() }
    );
    
    // Get existing session
    const session = await this.validateSession(validToken.sessionId);
    
    // Create new session with extended expiration
    const now = new Date();
    const newExpiresAt = new Date(now.getTime() + this.config.sessionTTL * 1000);
    
    // Update session
    session.expiresAt = newExpiresAt.toISOString();
    session.lastActivity = now.toISOString();
    
    // Create new JWT token
    const tokenPayload = {
      sessionId: session.sessionId,
      userId: session.userId,
      username: session.username,
      orgId: session.orgId,
      iat: Math.floor(now.getTime() / 1000),
      exp: Math.floor(newExpiresAt.getTime() / 1000)
    };
    
    session.token = jwt.sign(tokenPayload, this.config.jwtSecret, {
      algorithm: this.config.jwtAlgorithm
    });
    
    // Create new refresh token
    const newRefreshToken = await this.createRefreshToken(session.sessionId, session.userId);
    session.refreshToken = newRefreshToken.token;
    
    // Update storage
    await this.store.update('user_sessions',
      { sessionId: session.sessionId },
      {
        token: session.token,
        refreshToken: newRefreshToken.token,
        expiresAt: session.expiresAt,
        lastActivity: session.lastActivity
      }
    );
    
    // Update cache
    this.activeSessions.set(session.sessionId, session);
    
    if (this.cache) {
      await this.cache.setJSON(
        `session:${session.sessionId}`,
        session,
        this.config.sessionTTL
      );
    }
    
    await this.recordSessionEvent('session_refreshed', session.sessionId, {
      userId: session.userId,
      newExpiresAt: session.expiresAt
    });
    
    this.logger.info(`Session refreshed: ${session.sessionId}`, {
      userId: session.userId,
      newExpiresAt: session.expiresAt
    });
    
    return {
      sessionId: session.sessionId,
      token: session.token,
      refreshToken: newRefreshToken.token,
      expiresAt: session.expiresAt
    };
  }
  
  async updateSessionActivity(sessionId, activity = {}) {
    const session = this.activeSessions.get(sessionId);
    
    if (!session) {
      return false;
    }
    
    const now = new Date();
    session.lastActivity = now.toISOString();
    session.activityCount = (session.activityCount || 0) + 1;
    
    // Merge activity data
    if (activity.path) {
      session.lastPath = activity.path;
    }
    
    if (activity.action) {
      session.lastAction = activity.action;
    }
    
    // Update cache
    if (this.cache) {
      await this.cache.setJSON(
        `session:${sessionId}`,
        session,
        this.config.sessionTTL
      );
    }
    
    // Periodically update database (every 10 activities to reduce writes)
    if (session.activityCount % 10 === 0) {
      await this.store.update('user_sessions',
        { sessionId },
        {
          lastActivity: session.lastActivity,
          activityCount: session.activityCount,
          lastPath: session.lastPath,
          lastAction: session.lastAction
        }
      );
    }
    
    return true;
  }
  
  async expireSession(sessionId, reason = 'manual') {
    const session = this.activeSessions.get(sessionId);
    
    if (!session) {
      return false;
    }
    
    // Remove from memory
    this.activeSessions.delete(sessionId);
    
    // Remove from user sessions
    const userSessions = this.userSessions.get(session.userId);
    if (userSessions) {
      userSessions.delete(sessionId);
      if (userSessions.size === 0) {
        this.userSessions.delete(session.userId);
      }
    }
    
    // Update database
    await this.store.update('user_sessions',
      { sessionId },
      {
        status: 'expired',
        expiredAt: new Date().toISOString(),
        expiredReason: reason
      }
    );
    
    // Remove from cache
    if (this.cache) {
      await this.cache.del(`session:${sessionId}`);
    }
    
    // Invalidate refresh tokens
    await this.store.update('refresh_tokens',
      { sessionId, used: false },
      { used: true, usedAt: new Date().toISOString() }
    );
    
    await this.recordSessionEvent('session_expired', sessionId, {
      userId: session.userId,
      reason
    });
    
    this.logger.info(`Session expired: ${sessionId}`, {
      userId: session.userId,
      reason
    });
    
    return true;
  }
  
  async expireUserSessions(userId, excludeSessionId = null) {
    const userSessions = this.userSessions.get(userId);
    
    if (!userSessions || userSessions.size === 0) {
      return 0;
    }
    
    let expiredCount = 0;
    
    for (const sessionId of userSessions) {
      if (sessionId !== excludeSessionId) {
        const success = await this.expireSession(sessionId, 'user_logout_all');
        if (success) {
          expiredCount++;
        }
      }
    }
    
    return expiredCount;
  }
  
  async getUserSessions(userId) {
    const sessions = [];
    const userSessionIds = this.userSessions.get(userId);
    
    if (!userSessionIds || userSessionIds.size === 0) {
      return sessions;
    }
    
    for (const sessionId of userSessionIds) {
      const session = this.activeSessions.get(sessionId);
      if (session) {
        sessions.push({
          sessionId: session.sessionId,
          createdAt: session.createdAt,
          lastActivity: session.lastActivity,
          expiresAt: session.expiresAt,
          clientInfo: session.clientInfo,
          current: false // Will be set by caller if needed
        });
      }
    }
    
    return sessions.sort((a, b) => new Date(b.lastActivity) - new Date(a.lastActivity));
  }
  
  async enforceSessionLimits(userId) {
    const userSessions = this.userSessions.get(userId);
    
    if (!userSessions || userSessions.size < this.config.maxSessionsPerUser) {
      return;
    }
    
    // Get all sessions with their last activity
    const sessions = [];
    for (const sessionId of userSessions) {
      const session = this.activeSessions.get(sessionId);
      if (session) {
        sessions.push(session);
      }
    }
    
    // Sort by last activity (oldest first)
    sessions.sort((a, b) => new Date(a.lastActivity) - new Date(b.lastActivity));
    
    // Expire oldest sessions
    const sessionsToExpire = sessions.length - this.config.maxSessionsPerUser + 1;
    
    for (let i = 0; i < sessionsToExpire; i++) {
      await this.expireSession(sessions[i].sessionId, 'session_limit_exceeded');
    }
    
    this.logger.info(`Expired ${sessionsToExpire} old sessions for user: ${userId}`, {
      sessionLimit: this.config.maxSessionsPerUser
    });
  }
  
  async checkUserLockout(username) {
    const attempts = this.loginAttempts.get(username);
    
    if (!attempts) {
      return false;
    }
    
    const now = Date.now();
    
    // Check if lockout period has expired
    if (attempts.lockedUntil && now < attempts.lockedUntil) {
      const remainingTime = Math.ceil((attempts.lockedUntil - now) / 1000);
      throw new AuthenticationError(`Account locked. Try again in ${remainingTime} seconds.`);
    }
    
    // Reset if lockout period has expired
    if (attempts.lockedUntil && now >= attempts.lockedUntil) {
      this.loginAttempts.delete(username);
      return false;
    }
    
    // Check if threshold exceeded
    if (attempts.count >= this.config.lockoutThreshold) {
      attempts.lockedUntil = now + this.config.lockoutDuration;
      
      const lockoutMinutes = this.config.lockoutDuration / 60000;
      throw new AuthenticationError(`Too many failed attempts. Account locked for ${lockoutMinutes} minutes.`);
    }
    
    return false;
  }
  
  async recordFailedLogin(username, reason, clientInfo = {}) {
    // Update login attempts
    const attempts = this.loginAttempts.get(username) || { count: 0, firstAttempt: Date.now() };
    attempts.count++;
    attempts.lastAttempt = Date.now();
    this.loginAttempts.set(username, attempts);
    
    // Record in database
    const loginAttempt = {
      attemptId: crypto.randomUUID(),
      username,
      success: false,
      reason,
      timestamp: new Date().toISOString(),
      clientInfo,
      attemptNumber: attempts.count
    };
    
    await this.store.insert('login_attempts', loginAttempt);
    
    // Record in analytics
    if (this.batchAnalytics) {
      this.batchAnalytics.recordEvent(
        'system',
        'auth.login_failed',
        { username, reason, attemptNumber: attempts.count },
        { clientInfo }
      );
    }
    
    this.logger.warn(`Failed login attempt for user: ${username}`, {
      reason,
      attemptNumber: attempts.count,
      clientInfo
    });
  }
  
  async recordSuccessfulLogin(userId, sessionId, clientInfo = {}) {
    const loginEvent = {
      eventId: crypto.randomUUID(),
      userId,
      sessionId,
      success: true,
      timestamp: new Date().toISOString(),
      clientInfo
    };
    
    await this.store.insert('login_attempts', loginEvent);
    
    // Record in analytics
    if (this.batchAnalytics) {
      this.batchAnalytics.recordEvent(
        'system',
        'auth.login_success',
        { userId, sessionId },
        { clientInfo }
      );
    }
    
    this.logger.info(`Successful login for user: ${userId}`, {
      sessionId,
      clientInfo
    });
  }
  
  async verifyUserCredentials(username, password, orgId) {
    // Query real user database
    if (!this.store) {
      this.logger.error('Store not initialized - cannot verify credentials');
      return null;
    }

    try {
      // Find user by username or email
      let query = `
        FOR user IN users
        FILTER (user.username == @username OR user.email == @username)
      `;
      const bindVars = { username };

      // If orgId provided, filter by org access
      if (orgId) {
        query += ` AND (user.orgId == @orgId OR @orgId IN user.accessible_orgs OR user.accessible_orgs[*] == '*')`;
        bindVars.orgId = orgId;
      }

      query += ` LIMIT 1 RETURN user`;

      const users = await this.store.query(query, bindVars);

      if (!users || users.length === 0) {
        this.logger.debug('User not found', { username });
        return null;
      }

      const user = users[0];

      // Check if account is locked
      if (user.status === 'locked') {
        if (user.lockedUntil) {
          const lockExpiry = new Date(user.lockedUntil);
          if (new Date() < lockExpiry) {
            this.logger.warn('Locked account login attempt', { username });
            return null;
          }
          // Lockout expired, will be unlocked on successful login
        } else {
          return null;
        }
      }

      // Verify password - support multiple field names for compatibility
      const passwordHash = user.passwordHash || user.password_hash || user.password;
      if (!passwordHash) {
        this.logger.error('User has no password hash', { username });
        return null;
      }

      const passwordValid = await bcrypt.compare(password, passwordHash);

      if (!passwordValid) {
        return null;
      }

      // Return normalized user object
      return {
        userId: user._key,
        username: user.username,
        email: user.email,
        status: user.status,
        organizations: user.accessible_orgs || (user.orgId ? [user.orgId] : []),
        defaultOrgId: user.orgId,
        permissions: user.permissions || [],
        role: user.role || 'user',
        name: user.name
      };

    } catch (error) {
      this.logger.error('Error verifying credentials', { username, error: error.message });
      return null;
    }
  }
  
  extractClientInfo(context) {
    return {
      userAgent: context.userAgent || context.headers?.['user-agent'] || '',
      ipAddress: context.ipAddress || context.ip || context.headers?.['x-forwarded-for'] || '',
      platform: this.detectPlatform(context.userAgent || context.headers?.['user-agent'] || '')
    };
  }
  
  detectPlatform(userAgent) {
    if (/mobile/i.test(userAgent)) return 'mobile';
    if (/tablet/i.test(userAgent)) return 'tablet';
    if (/windows/i.test(userAgent)) return 'windows';
    if (/mac/i.test(userAgent)) return 'mac';
    if (/linux/i.test(userAgent)) return 'linux';
    return 'unknown';
  }
  
  generateSessionId() {
    return crypto.randomBytes(this.config.sessionIdLength).toString('hex');
  }
  
  sanitizeUser(user) {
    // Remove sensitive data from user object
    const { passwordHash, ...sanitized } = user;
    return sanitized;
  }
  
  validateCredentials(credentials) {
    if (!credentials.username || !credentials.password) {
      throw new ValidationError('Username and password are required');
    }
    
    if (typeof credentials.username !== 'string' || typeof credentials.password !== 'string') {
      throw new ValidationError('Username and password must be strings');
    }
    
    if (credentials.username.length > 255) {
      throw new ValidationError('Username is too long');
    }
    
    if (credentials.password.length < 8) {
      throw new ValidationError('Password must be at least 8 characters');
    }
  }
  
  startCleanupTimer() {
    this.cleanupTimer = setInterval(() => {
      this.performCleanup();
    }, this.config.cleanupInterval);
    
    this.logger.info('Session cleanup timer started', {
      interval: this.config.cleanupInterval
    });
  }
  
  async performCleanup() {
    try {
      await this.cleanupExpiredSessions();
      await this.cleanupOldLoginAttempts();
      
    } catch (error) {
      this.logger.error('Session cleanup failed:', error);
    }
  }
  
  async cleanupExpiredSessions() {
    const now = new Date().toISOString();
    const expiredSessionIds = [];
    
    // Find expired sessions in memory
    for (const [sessionId, session] of this.activeSessions) {
      if (session.expiresAt <= now) {
        expiredSessionIds.push(sessionId);
      }
    }
    
    // Expire them
    for (const sessionId of expiredSessionIds) {
      await this.expireSession(sessionId, 'cleanup');
    }
    
    // Also clean database
    const dbCleanup = await this.store.update('user_sessions',
      {
        expiresAt: { $lte: now },
        status: 'active'
      },
      {
        status: 'expired',
        expiredAt: now,
        expiredReason: 'cleanup'
      }
    );
    
    if (expiredSessionIds.length > 0 || dbCleanup > 0) {
      this.logger.info(`Cleaned up expired sessions`, {
        memoryCleanup: expiredSessionIds.length,
        databaseCleanup: dbCleanup
      });
    }
  }
  
  async cleanupOldLoginAttempts() {
    const cutoffTime = Date.now() - this.config.lockoutDuration * 2; // Keep attempts for 2x lockout duration
    
    // Clean memory
    for (const [username, attempts] of this.loginAttempts) {
      if (attempts.firstAttempt < cutoffTime) {
        this.loginAttempts.delete(username);
      }
    }
    
    // Clean database
    const cutoffDate = new Date(cutoffTime).toISOString();
    const deletedCount = await this.store.deleteMany('login_attempts', {
      timestamp: { $lt: cutoffDate }
    });
    
    if (deletedCount > 0) {
      this.logger.info(`Cleaned up ${deletedCount} old login attempts`);
    }
  }
  
  async recordSessionEvent(eventType, sessionId, data = {}) {
    const event = {
      eventId: crypto.randomUUID(),
      eventType,
      sessionId,
      data,
      timestamp: new Date().toISOString()
    };
    
    try {
      await this.store.insert('session_events', event);
    } catch (error) {
      this.logger.error('Failed to record session event:', error);
    }
    
    // Record in analytics
    if (this.batchAnalytics) {
      this.batchAnalytics.recordEvent(
        data.userId || 'system',
        `session.${eventType}`,
        data,
        { sessionId }
      );
    }
  }
  
  async getSessionStats() {
    const stats = {
      activeSessions: this.activeSessions.size,
      totalUsers: this.userSessions.size,
      averageSessionsPerUser: this.userSessions.size > 0 ? 
        this.activeSessions.size / this.userSessions.size : 0,
      sessionsByStatus: await this.getSessionsByStatus(),
      recentLogins: await this.getRecentLoginStats()
    };
    
    return stats;
  }
  
  async getSessionsByStatus() {
    try {
      const sessions = await this.store.find('user_sessions', {});
      const statusCounts = {};
      
      for (const session of sessions) {
        const status = session.status || 'unknown';
        statusCounts[status] = (statusCounts[status] || 0) + 1;
      }
      
      return statusCounts;
      
    } catch (error) {
      this.logger.error('Failed to get sessions by status:', error);
      return {};
    }
  }
  
  async getRecentLoginStats() {
    try {
      const oneDayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      
      const recentAttempts = await this.store.find('login_attempts', {
        timestamp: { $gte: oneDayAgo }
      });
      
      const successful = recentAttempts.filter(a => a.success).length;
      const failed = recentAttempts.filter(a => !a.success).length;
      
      return {
        total: recentAttempts.length,
        successful,
        failed,
        successRate: recentAttempts.length > 0 ? successful / recentAttempts.length : 0
      };
      
    } catch (error) {
      this.logger.error('Failed to get recent login stats:', error);
      return { total: 0, successful: 0, failed: 0, successRate: 0 };
    }
  }
  
  async shutdown() {
    this.logger.info('Shutting down SessionManager');
    
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
    }
    
    // Expire all active sessions
    const sessionIds = Array.from(this.activeSessions.keys());
    
    for (const sessionId of sessionIds) {
      await this.expireSession(sessionId, 'shutdown');
    }
    
    // Clear data structures
    this.activeSessions.clear();
    this.userSessions.clear();
    this.loginAttempts.clear();
    
    this.logger.info('SessionManager shutdown complete');
  }
}