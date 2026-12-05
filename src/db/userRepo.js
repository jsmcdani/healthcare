// src/db/userRepo.js
// User repository for ArangoDB - integrates with existing users collection
// IMPORTANT: This extends the existing user system, not replaces it

import bcrypt from 'bcrypt';
import crypto from 'crypto';
import { Logger } from '../utils/logger.js';

const logger = new Logger('UserRepo');
const SALT_ROUNDS = 12;

/**
 * UserRepository - CRUD operations for users collection
 * Works with existing user schema:
 * - _key: ArangoDB document key
 * - username: login username
 * - email: user email
 * - passwordHash: bcrypt hashed password
 * - orgId: primary organization ID
 * - accessible_orgs: array of org IDs user can access
 * - role: user role (admin, user, etc.)
 * - permissions: array of permission strings
 * - status: 'active', 'inactive', 'locked'
 * - lastLogin: ISO date string
 * - loginAttempts: failed login count
 * - createdAt, updatedAt: timestamps
 */
export class UserRepository {
  constructor(db) {
    this.db = db;
    this.collectionName = 'users';
  }

  /**
   * Find user by username or email
   * @param {string} identifier - username or email
   * @param {string} orgId - optional org filter
   * @returns {Promise<Object|null>}
   */
  async findByUsernameOrEmail(identifier, orgId = null) {
    try {
      let query = `
        FOR user IN ${this.collectionName}
        FILTER (user.username == @identifier OR user.email == @identifier)
      `;

      const bindVars = { identifier };

      if (orgId) {
        query += ` AND (user.orgId == @orgId OR @orgId IN user.accessible_orgs)`;
        bindVars.orgId = orgId;
      }

      query += ` LIMIT 1 RETURN user`;

      const cursor = await this.db.query(query, bindVars);
      const users = await cursor.all();
      return users.length > 0 ? users[0] : null;
    } catch (error) {
      logger.error('Error finding user by username/email', { identifier, error: error.message });
      throw error;
    }
  }

  /**
   * Find user by ID (_key)
   * @param {string} userId
   * @returns {Promise<Object|null>}
   */
  async findById(userId) {
    try {
      const collection = this.db.collection(this.collectionName);
      const user = await collection.document(userId);
      return user;
    } catch (error) {
      if (error.code === 404 || error.isArangoError && error.errorNum === 1202) {
        return null;
      }
      logger.error('Error finding user by ID', { userId, error: error.message });
      throw error;
    }
  }

  /**
   * Create new user
   * @param {Object} userData
   * @returns {Promise<Object>}
   */
  async create(userData) {
    const now = new Date().toISOString();

    // Hash password if provided as plaintext
    let passwordHash = userData.passwordHash;
    if (userData.password && !userData.passwordHash) {
      passwordHash = await bcrypt.hash(userData.password, SALT_ROUNDS);
    }

    const user = {
      username: userData.username,
      email: userData.email || userData.username,
      passwordHash,
      orgId: userData.orgId,
      accessible_orgs: userData.accessible_orgs || (userData.orgId ? [userData.orgId] : []),
      org_permissions: userData.org_permissions || {},
      role: userData.role || 'user',
      permissions: userData.permissions || ['read'],
      status: userData.status || 'active',
      name: userData.name || userData.username?.split('@')[0],
      loginAttempts: 0,
      lastLogin: null,
      createdAt: now,
      updatedAt: now
    };

    try {
      const collection = this.db.collection(this.collectionName);
      const result = await collection.save(user);

      logger.info('User created', { userId: result._key, username: user.username });

      return { ...user, _key: result._key, _id: result._id };
    } catch (error) {
      logger.error('Error creating user', { username: userData.username, error: error.message });
      throw error;
    }
  }

  /**
   * Update user by ID
   * @param {string} userId
   * @param {Object} updates
   * @returns {Promise<Object>}
   */
  async update(userId, updates) {
    const now = new Date().toISOString();

    // If updating password, hash it
    if (updates.password) {
      updates.passwordHash = await bcrypt.hash(updates.password, SALT_ROUNDS);
      delete updates.password;
    }

    const updateData = {
      ...updates,
      updatedAt: now
    };

    try {
      const collection = this.db.collection(this.collectionName);
      const result = await collection.update(userId, updateData, { returnNew: true });

      logger.info('User updated', { userId });

      return result.new;
    } catch (error) {
      logger.error('Error updating user', { userId, error: error.message });
      throw error;
    }
  }

  /**
   * Verify user password
   * @param {Object} user - user document with passwordHash
   * @param {string} password - plaintext password to verify
   * @returns {Promise<boolean>}
   */
  async verifyPassword(user, password) {
    if (!user || !password) return false;

    // Support multiple password hash field names for compatibility
    const hash = user.passwordHash || user.password_hash || user.password;
    if (!hash) return false;

    return bcrypt.compare(password, hash);
  }

  /**
   * Change user password
   * @param {string} userId
   * @param {string} currentPassword
   * @param {string} newPassword
   * @returns {Promise<boolean>}
   */
  async changePassword(userId, currentPassword, newPassword) {
    const user = await this.findById(userId);
    if (!user) {
      throw new Error('User not found');
    }

    const isValid = await this.verifyPassword(user, currentPassword);
    if (!isValid) {
      throw new Error('Current password is incorrect');
    }

    const newHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
    await this.update(userId, { passwordHash: newHash });

    logger.info('Password changed', { userId });
    return true;
  }

  /**
   * Generate password reset token
   * @param {string} email
   * @returns {Promise<Object>} { token, expiresAt }
   */
  async generateResetToken(email) {
    const user = await this.findByUsernameOrEmail(email);
    if (!user) {
      // Don't reveal if user exists
      logger.warn('Reset token requested for unknown email', { email });
      return null;
    }

    const token = crypto.randomBytes(32).toString('hex');
    const tokenHash = await bcrypt.hash(token, SALT_ROUNDS);
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000).toISOString(); // 1 hour

    await this.update(user._key, {
      resetTokenHash: tokenHash,
      resetTokenExpiresAt: expiresAt
    });

    logger.info('Reset token generated', { userId: user._key });

    return {
      token,
      expiresAt,
      userId: user._key
    };
  }

  /**
   * Reset password using token
   * @param {string} token
   * @param {string} newPassword
   * @returns {Promise<boolean>}
   */
  async resetPasswordWithToken(token, newPassword) {
    // Find users with non-expired reset tokens
    const cursor = await this.db.query(`
      FOR user IN ${this.collectionName}
      FILTER user.resetTokenExpiresAt != null
        AND user.resetTokenExpiresAt > @now
      RETURN user
    `, { now: new Date().toISOString() });

    const users = await cursor.all();

    // Find matching token
    let matchedUser = null;
    for (const user of users) {
      if (user.resetTokenHash) {
        const isMatch = await bcrypt.compare(token, user.resetTokenHash);
        if (isMatch) {
          matchedUser = user;
          break;
        }
      }
    }

    if (!matchedUser) {
      throw new Error('Invalid or expired reset token');
    }

    // Update password and clear reset token
    const newHash = await bcrypt.hash(newPassword, SALT_ROUNDS);
    await this.update(matchedUser._key, {
      passwordHash: newHash,
      resetTokenHash: null,
      resetTokenExpiresAt: null,
      loginAttempts: 0 // Reset failed attempts
    });

    logger.info('Password reset via token', { userId: matchedUser._key });
    return true;
  }

  /**
   * Record successful login
   * @param {string} userId
   */
  async recordLogin(userId) {
    await this.update(userId, {
      lastLogin: new Date().toISOString(),
      loginAttempts: 0
    });
  }

  /**
   * Record failed login attempt
   * @param {string} userId
   * @returns {Promise<number>} current attempt count
   */
  async recordFailedLogin(userId) {
    const user = await this.findById(userId);
    const attempts = (user?.loginAttempts || 0) + 1;

    const updates = { loginAttempts: attempts };

    // Lock account after 5 failed attempts
    if (attempts >= 5) {
      updates.status = 'locked';
      updates.lockedUntil = new Date(Date.now() + 15 * 60 * 1000).toISOString(); // 15 min
      logger.warn('User account locked due to failed attempts', { userId, attempts });
    }

    await this.update(userId, updates);
    return attempts;
  }

  /**
   * Check if user is locked
   * @param {Object} user
   * @returns {boolean}
   */
  isLocked(user) {
    if (!user) return false;
    if (user.status !== 'locked') return false;

    // Check if lockout has expired
    if (user.lockedUntil) {
      const lockExpiry = new Date(user.lockedUntil);
      if (new Date() > lockExpiry) {
        // Lockout expired - should be unlocked
        return false;
      }
    }

    return true;
  }

  /**
   * Unlock user account
   * @param {string} userId
   */
  async unlock(userId) {
    await this.update(userId, {
      status: 'active',
      loginAttempts: 0,
      lockedUntil: null
    });
    logger.info('User account unlocked', { userId });
  }

  /**
   * Find users by org
   * @param {string} orgId
   * @returns {Promise<Array>}
   */
  async findByOrg(orgId) {
    const cursor = await this.db.query(`
      FOR user IN ${this.collectionName}
      FILTER user.orgId == @orgId OR @orgId IN user.accessible_orgs
      RETURN UNSET(user, 'passwordHash', 'resetTokenHash')
    `, { orgId });

    return cursor.all();
  }

  /**
   * Delete user (soft delete by setting status)
   * @param {string} userId
   */
  async delete(userId) {
    await this.update(userId, { status: 'deleted' });
    logger.info('User deleted (soft)', { userId });
  }

  /**
   * Hard delete user
   * @param {string} userId
   */
  async hardDelete(userId) {
    const collection = this.db.collection(this.collectionName);
    await collection.remove(userId);
    logger.info('User deleted (hard)', { userId });
  }
}

// Singleton factory function for use across the app
let instance = null;

export function getUserRepo(db) {
  if (!instance && db) {
    instance = new UserRepository(db);
  }
  return instance;
}

export default UserRepository;
