/**
 * User Management Tools for Claude Admin Agent
 *
 * Complete user lifecycle management including:
 * - User CRUD operations
 * - Organization assignment
 * - Role management
 * - Password reset
 * - User invitations
 */

import bcrypt from 'bcrypt';
import crypto from 'crypto';

export const userManagementTools = [
  {
    name: 'list_users',
    description: 'List all users in the system or filter by organization, status, or role. Returns user details without sensitive information.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Filter by organization ID. Use "pending" to list users awaiting org assignment.'
        },
        status: {
          type: 'string',
          enum: ['active', 'inactive', 'pending_verification', 'locked', 'all'],
          description: 'Filter by user status. Default is "all".'
        },
        role: {
          type: 'string',
          enum: ['user', 'admin', 'org_admin', 'platform_admin', 'all'],
          description: 'Filter by role. Default is "all".'
        },
        limit: {
          type: 'number',
          description: 'Maximum number of users to return. Default is 50.'
        }
      }
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      let filters = [];
      let bindVars = {};

      if (input.orgId) {
        filters.push('u.orgId == @orgId');
        bindVars.orgId = input.orgId;
      }

      if (input.status && input.status !== 'all') {
        filters.push('u.status == @status');
        bindVars.status = input.status;
      }

      if (input.role && input.role !== 'all') {
        filters.push('u.role == @role');
        bindVars.role = input.role;
      }

      const filterClause = filters.length > 0 ? `FILTER ${filters.join(' AND ')}` : '';
      const limit = input.limit || 50;

      const query = `
        FOR u IN users
        ${filterClause}
        LIMIT ${limit}
        RETURN {
          id: u._key,
          username: u.username,
          email: u.email,
          name: u.name,
          role: u.role,
          status: u.status,
          orgId: u.orgId,
          createdAt: u.createdAt,
          lastLogin: u.lastLogin,
          emailVerified: u.emailVerifiedAt != null
        }
      `;

      const cursor = await db.query(query, bindVars);
      const users = await cursor.all();

      return {
        success: true,
        count: users.length,
        users: users
      };
    }
  },

  {
    name: 'get_user',
    description: 'Get detailed information about a specific user by ID, username, or email.',
    input_schema: {
      type: 'object',
      properties: {
        userId: {
          type: 'string',
          description: 'User ID (_key)'
        },
        username: {
          type: 'string',
          description: 'Username to look up'
        },
        email: {
          type: 'string',
          description: 'Email to look up'
        }
      }
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      let query, bindVars;

      if (input.userId) {
        query = 'FOR u IN users FILTER u._key == @id RETURN u';
        bindVars = { id: input.userId };
      } else if (input.username) {
        query = 'FOR u IN users FILTER u.username == @username RETURN u';
        bindVars = { username: input.username };
      } else if (input.email) {
        query = 'FOR u IN users FILTER u.email == @email RETURN u';
        bindVars = { email: input.email };
      } else {
        return { success: false, error: 'Must provide userId, username, or email' };
      }

      const cursor = await db.query(query, bindVars);
      const users = await cursor.all();

      if (users.length === 0) {
        return { success: false, error: 'User not found' };
      }

      const user = users[0];

      // Return user without sensitive fields
      return {
        success: true,
        user: {
          id: user._key,
          username: user.username,
          email: user.email,
          name: user.name,
          role: user.role,
          status: user.status,
          orgId: user.orgId,
          permissions: user.permissions,
          accessibleOrgs: user.accessible_orgs,
          createdAt: user.createdAt,
          updatedAt: user.updatedAt,
          lastLogin: user.lastLogin,
          emailVerified: user.emailVerifiedAt != null,
          emailVerifiedAt: user.emailVerifiedAt,
          loginAttempts: user.loginAttempts,
          isLocked: user.loginAttempts >= 5
        }
      };
    }
  },

  {
    name: 'create_user',
    description: 'Create a new user in an organization. User will be active immediately (no email verification required for admin-created users).',
    input_schema: {
      type: 'object',
      properties: {
        username: {
          type: 'string',
          description: 'Unique username'
        },
        email: {
          type: 'string',
          description: 'User email address'
        },
        password: {
          type: 'string',
          description: 'Initial password (minimum 8 characters)'
        },
        name: {
          type: 'string',
          description: 'User full name'
        },
        orgId: {
          type: 'string',
          description: 'Organization ID to assign user to'
        },
        role: {
          type: 'string',
          enum: ['user', 'admin', 'org_admin'],
          description: 'User role. Default is "user".'
        },
        permissions: {
          type: 'array',
          items: { type: 'string' },
          description: 'Additional permissions for the user'
        }
      },
      required: ['username', 'email', 'password', 'name', 'orgId']
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      // Validate password
      if (input.password.length < 8) {
        return { success: false, error: 'Password must be at least 8 characters' };
      }

      // Check for existing user
      const existingQuery = await db.query(`
        FOR u IN users
        FILTER u.username == @username OR u.email == @email
        RETURN u
      `, { username: input.username, email: input.email });
      const existing = await existingQuery.all();

      if (existing.length > 0) {
        return { success: false, error: 'User with this username or email already exists' };
      }

      // Hash password
      const passwordHash = await bcrypt.hash(input.password, 12);

      // Default permissions by role
      const rolePermissions = {
        user: ['read'],
        admin: ['read', 'write', 'admin:read'],
        org_admin: ['read', 'write', 'admin:read', 'admin:write', 'users:read', 'users:write']
      };

      const role = input.role || 'user';
      const basePermissions = rolePermissions[role] || ['read'];
      const permissions = [...new Set([...basePermissions, ...(input.permissions || [])])];

      const now = new Date().toISOString();
      // Generate unique userId before insert to satisfy unique constraint
      const userId = `user_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

      const newUser = {
        _key: userId,
        username: input.username,
        email: input.email,
        passwordHash: passwordHash,
        name: input.name,
        orgId: input.orgId,
        userId: userId,
        role: role,
        permissions: permissions,
        accessible_orgs: [input.orgId],
        org_permissions: { [input.orgId]: permissions },
        status: 'active',
        emailVerifiedAt: now, // Admin-created users are pre-verified
        createdAt: now,
        updatedAt: now,
        lastLogin: null,
        loginAttempts: 0,
        metadata: {
          createdBy: input._actor || 'admin-agent',
          source: 'admin_create_user'
        }
      };

      const collection = db.collection('users');
      const result = await collection.save(newUser);

      return {
        success: true,
        message: `User ${input.username} created successfully`,
        user: {
          id: result._key,
          username: input.username,
          email: input.email,
          name: input.name,
          role: role,
          orgId: input.orgId,
          status: 'active'
        }
      };
    }
  },

  {
    name: 'update_user',
    description: 'Update user properties including role, status, permissions, or organization assignment.',
    input_schema: {
      type: 'object',
      properties: {
        userId: {
          type: 'string',
          description: 'User ID to update'
        },
        name: {
          type: 'string',
          description: 'New display name'
        },
        role: {
          type: 'string',
          enum: ['user', 'admin', 'org_admin'],
          description: 'New role'
        },
        status: {
          type: 'string',
          enum: ['active', 'inactive', 'locked'],
          description: 'New status'
        },
        orgId: {
          type: 'string',
          description: 'New organization assignment'
        },
        permissions: {
          type: 'array',
          items: { type: 'string' },
          description: 'New permissions array (replaces existing)'
        },
        addPermissions: {
          type: 'array',
          items: { type: 'string' },
          description: 'Permissions to add to existing'
        },
        removePermissions: {
          type: 'array',
          items: { type: 'string' },
          description: 'Permissions to remove from existing'
        }
      },
      required: ['userId']
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      // Get current user
      const cursor = await db.query('FOR u IN users FILTER u._key == @id RETURN u', { id: input.userId });
      const users = await cursor.all();

      if (users.length === 0) {
        return { success: false, error: 'User not found' };
      }

      const currentUser = users[0];
      const updates = { updatedAt: new Date().toISOString() };

      if (input.name) updates.name = input.name;
      if (input.role) updates.role = input.role;
      if (input.status) updates.status = input.status;
      if (input.orgId) {
        updates.orgId = input.orgId;
        // Add to accessible orgs if not already there
        const accessibleOrgs = new Set(currentUser.accessible_orgs || []);
        accessibleOrgs.add(input.orgId);
        updates.accessible_orgs = Array.from(accessibleOrgs);
      }

      // Handle permissions
      if (input.permissions) {
        updates.permissions = input.permissions;
      } else {
        let perms = new Set(currentUser.permissions || []);
        if (input.addPermissions) {
          input.addPermissions.forEach(p => perms.add(p));
        }
        if (input.removePermissions) {
          input.removePermissions.forEach(p => perms.delete(p));
        }
        if (input.addPermissions || input.removePermissions) {
          updates.permissions = Array.from(perms);
        }
      }

      // Unlock if status changed to active
      if (input.status === 'active') {
        updates.loginAttempts = 0;
      }

      await db.query(`
        FOR u IN users
        FILTER u._key == @id
        UPDATE u WITH @updates IN users
      `, { id: input.userId, updates });

      return {
        success: true,
        message: `User ${currentUser.username} updated successfully`,
        updates: Object.keys(updates).filter(k => k !== 'updatedAt')
      };
    }
  },

  {
    name: 'delete_user',
    description: 'Delete a user from the system. This action is irreversible. Requires confirmation.',
    input_schema: {
      type: 'object',
      properties: {
        userId: {
          type: 'string',
          description: 'User ID to delete'
        },
        confirm: {
          type: 'boolean',
          description: 'Must be true to confirm deletion'
        }
      },
      required: ['userId', 'confirm']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Deletion requires confirmation. Set confirm: true to proceed.',
          warning: 'This action is irreversible. The user will be permanently deleted.'
        };
      }

      const db = orchestrator.arango.db;

      // Get user first for logging
      const cursor = await db.query('FOR u IN users FILTER u._key == @id RETURN u', { id: input.userId });
      const users = await cursor.all();

      if (users.length === 0) {
        return { success: false, error: 'User not found' };
      }

      const user = users[0];

      // Don't allow deleting platform admins
      if (user.role === 'platform_admin') {
        return { success: false, error: 'Cannot delete platform admin users' };
      }

      await db.query('FOR u IN users FILTER u._key == @id REMOVE u IN users', { id: input.userId });

      return {
        success: true,
        message: `User ${user.username} (${user.email}) has been deleted`,
        deletedUser: {
          id: user._key,
          username: user.username,
          email: user.email,
          orgId: user.orgId
        }
      };
    }
  },

  {
    name: 'assign_user_to_org',
    description: 'Assign a user to an organization. Use this for users in "pending" status or to move users between orgs.',
    input_schema: {
      type: 'object',
      properties: {
        userId: {
          type: 'string',
          description: 'User ID to assign'
        },
        username: {
          type: 'string',
          description: 'Username to assign (alternative to userId)'
        },
        email: {
          type: 'string',
          description: 'Email to assign (alternative to userId)'
        },
        orgId: {
          type: 'string',
          description: 'Organization ID to assign user to'
        },
        role: {
          type: 'string',
          enum: ['user', 'admin', 'org_admin'],
          description: 'Role in the new org. Defaults to current role.'
        }
      },
      required: ['orgId']
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      // Find user
      let query, bindVars;
      if (input.userId) {
        query = 'FOR u IN users FILTER u._key == @id RETURN u';
        bindVars = { id: input.userId };
      } else if (input.username) {
        query = 'FOR u IN users FILTER u.username == @username RETURN u';
        bindVars = { username: input.username };
      } else if (input.email) {
        query = 'FOR u IN users FILTER u.email == @email RETURN u';
        bindVars = { email: input.email };
      } else {
        return { success: false, error: 'Must provide userId, username, or email' };
      }

      const cursor = await db.query(query, bindVars);
      const users = await cursor.all();

      if (users.length === 0) {
        return { success: false, error: 'User not found' };
      }

      const user = users[0];
      const previousOrg = user.orgId;

      // Verify org exists
      const orgCursor = await db.query(`
        FOR o IN organizations
        FILTER o.orgId == @orgId OR o._key == @orgId
        RETURN o
      `, { orgId: input.orgId });
      const orgs = await orgCursor.all();

      if (orgs.length === 0) {
        return { success: false, error: `Organization ${input.orgId} not found` };
      }

      const org = orgs[0];

      // Update user
      const updates = {
        orgId: org.orgId,
        userId: user._key,
        updatedAt: new Date().toISOString()
      };

      if (input.role) {
        updates.role = input.role;
      }

      // Add to accessible orgs
      const accessibleOrgs = new Set(user.accessible_orgs || []);
      accessibleOrgs.add(org.orgId);
      updates.accessible_orgs = Array.from(accessibleOrgs);

      await db.query(`
        FOR u IN users
        FILTER u._key == @key
        UPDATE u WITH @updates IN users
      `, { key: user._key, updates });

      return {
        success: true,
        message: `User ${user.username} assigned to ${org.name || org.orgId}`,
        assignment: {
          userId: user._key,
          username: user.username,
          previousOrg: previousOrg,
          newOrg: org.orgId,
          orgName: org.name,
          role: input.role || user.role
        }
      };
    }
  },

  {
    name: 'invite_user',
    description: 'Send an invitation email to a new user. Creates an invite token and sends email.',
    input_schema: {
      type: 'object',
      properties: {
        email: {
          type: 'string',
          description: 'Email address to invite'
        },
        orgId: {
          type: 'string',
          description: 'Organization to invite user to'
        },
        role: {
          type: 'string',
          enum: ['user', 'admin', 'org_admin'],
          description: 'Role the invited user will have. Default is "user".'
        },
        inviterName: {
          type: 'string',
          description: 'Name of person sending invite (for email)'
        },
        expiresInDays: {
          type: 'number',
          description: 'Days until invite expires. Default is 7.'
        }
      },
      required: ['email', 'orgId']
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      // Check if user already exists
      const existingCursor = await db.query('FOR u IN users FILTER u.email == @email RETURN u', { email: input.email });
      const existing = await existingCursor.all();

      if (existing.length > 0) {
        return { success: false, error: 'User with this email already exists' };
      }

      // Get org info
      const orgCursor = await db.query(`
        FOR o IN organizations
        FILTER o.orgId == @orgId OR o._key == @orgId
        RETURN o
      `, { orgId: input.orgId });
      const orgs = await orgCursor.all();

      if (orgs.length === 0) {
        return { success: false, error: `Organization ${input.orgId} not found` };
      }

      const org = orgs[0];

      // Generate invite token
      const inviteToken = crypto.randomBytes(32).toString('hex');
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + (input.expiresInDays || 7));

      // Save invite
      const invite = {
        email: input.email,
        orgId: org.orgId,
        orgName: org.name,
        role: input.role || 'user',
        token: await bcrypt.hash(inviteToken, 10),
        invitedBy: input._actor || 'admin-agent',
        inviterName: input.inviterName,
        expiresAt: expiresAt.toISOString(),
        createdAt: new Date().toISOString(),
        status: 'pending'
      };

      const invitesCollection = db.collection('user_invites');
      await invitesCollection.save(invite);

      // Send email
      try {
        const { getEmailService } = await import('../../services/EmailService.js');
        const emailService = getEmailService();
        await emailService.sendInviteEmail(
          input.email,
          inviteToken,
          org.name || org.orgId,
          input.inviterName
        );
      } catch (emailError) {
        // Log but don't fail - invite is created
        console.warn('Failed to send invite email:', emailError.message);
      }

      return {
        success: true,
        message: `Invitation sent to ${input.email}`,
        invite: {
          email: input.email,
          orgId: org.orgId,
          orgName: org.name,
          role: input.role || 'user',
          expiresAt: expiresAt.toISOString(),
          _devToken: process.env.NODE_ENV === 'development' ? inviteToken : undefined
        }
      };
    }
  },

  {
    name: 'reset_user_password',
    description: 'Admin password reset - sets a new password directly without requiring current password.',
    input_schema: {
      type: 'object',
      properties: {
        userId: {
          type: 'string',
          description: 'User ID to reset'
        },
        username: {
          type: 'string',
          description: 'Username to reset (alternative to userId)'
        },
        email: {
          type: 'string',
          description: 'Email to reset (alternative to userId)'
        },
        newPassword: {
          type: 'string',
          description: 'New password to set (minimum 8 characters)'
        },
        forceChange: {
          type: 'boolean',
          description: 'Require user to change password on next login. Default is true.'
        }
      },
      required: ['newPassword']
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      if (input.newPassword.length < 8) {
        return { success: false, error: 'Password must be at least 8 characters' };
      }

      // Find user
      let query, bindVars;
      if (input.userId) {
        query = 'FOR u IN users FILTER u._key == @id RETURN u';
        bindVars = { id: input.userId };
      } else if (input.username) {
        query = 'FOR u IN users FILTER u.username == @username RETURN u';
        bindVars = { username: input.username };
      } else if (input.email) {
        query = 'FOR u IN users FILTER u.email == @email RETURN u';
        bindVars = { email: input.email };
      } else {
        return { success: false, error: 'Must provide userId, username, or email' };
      }

      const cursor = await db.query(query, bindVars);
      const users = await cursor.all();

      if (users.length === 0) {
        return { success: false, error: 'User not found' };
      }

      const user = users[0];

      // Hash new password
      const passwordHash = await bcrypt.hash(input.newPassword, 12);

      const updates = {
        passwordHash: passwordHash,
        loginAttempts: 0,
        status: 'active',
        updatedAt: new Date().toISOString(),
        passwordResetAt: new Date().toISOString(),
        passwordResetBy: input._actor || 'admin-agent',
        forcePasswordChange: input.forceChange !== false
      };

      await db.query(`
        FOR u IN users
        FILTER u._key == @key
        UPDATE u WITH @updates IN users
      `, { key: user._key, updates });

      return {
        success: true,
        message: `Password reset for ${user.username}`,
        user: {
          id: user._key,
          username: user.username,
          email: user.email,
          forcePasswordChange: updates.forcePasswordChange
        }
      };
    }
  },

  {
    name: 'unlock_user',
    description: 'Unlock a user account that has been locked due to too many failed login attempts.',
    input_schema: {
      type: 'object',
      properties: {
        userId: {
          type: 'string',
          description: 'User ID to unlock'
        },
        username: {
          type: 'string',
          description: 'Username to unlock (alternative to userId)'
        },
        email: {
          type: 'string',
          description: 'Email to unlock (alternative to userId)'
        }
      }
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      // Find user
      let query, bindVars;
      if (input.userId) {
        query = 'FOR u IN users FILTER u._key == @id RETURN u';
        bindVars = { id: input.userId };
      } else if (input.username) {
        query = 'FOR u IN users FILTER u.username == @username RETURN u';
        bindVars = { username: input.username };
      } else if (input.email) {
        query = 'FOR u IN users FILTER u.email == @email RETURN u';
        bindVars = { email: input.email };
      } else {
        return { success: false, error: 'Must provide userId, username, or email' };
      }

      const cursor = await db.query(query, bindVars);
      const users = await cursor.all();

      if (users.length === 0) {
        return { success: false, error: 'User not found' };
      }

      const user = users[0];

      await db.query(`
        FOR u IN users
        FILTER u._key == @key
        UPDATE u WITH {
          loginAttempts: 0,
          status: 'active',
          updatedAt: @now,
          unlockedAt: @now,
          unlockedBy: @actor
        } IN users
      `, {
        key: user._key,
        now: new Date().toISOString(),
        actor: input._actor || 'admin-agent'
      });

      return {
        success: true,
        message: `User ${user.username} has been unlocked`,
        user: {
          id: user._key,
          username: user.username,
          email: user.email,
          previousAttempts: user.loginAttempts
        }
      };
    }
  },

  {
    name: 'list_pending_users',
    description: 'List all users awaiting organization assignment (orgId = "pending").',
    input_schema: {
      type: 'object',
      properties: {
        status: {
          type: 'string',
          enum: ['pending_verification', 'active', 'all'],
          description: 'Filter by verification status. Default is "all".'
        }
      }
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      let statusFilter = '';
      if (input.status && input.status !== 'all') {
        statusFilter = 'AND u.status == @status';
      }

      const query = `
        FOR u IN users
        FILTER u.orgId == 'pending' ${statusFilter}
        RETURN {
          id: u._key,
          username: u.username,
          email: u.email,
          name: u.name,
          status: u.status,
          createdAt: u.createdAt,
          emailVerified: u.emailVerifiedAt != null
        }
      `;

      const cursor = await db.query(query, input.status ? { status: input.status } : {});
      const users = await cursor.all();

      return {
        success: true,
        count: users.length,
        pendingUsers: users,
        message: users.length === 0
          ? 'No pending users awaiting organization assignment'
          : `Found ${users.length} user(s) awaiting organization assignment`
      };
    }
  },

  {
    name: 'list_pending_invites',
    description: 'List all pending user invitations.',
    input_schema: {
      type: 'object',
      properties: {
        orgId: {
          type: 'string',
          description: 'Filter by organization ID'
        },
        includeExpired: {
          type: 'boolean',
          description: 'Include expired invites. Default is false.'
        }
      }
    },
    handler: async (orchestrator, input) => {
      const db = orchestrator.arango.db;

      let filters = ["i.status == 'pending'"];
      let bindVars = {};

      if (input.orgId) {
        filters.push('i.orgId == @orgId');
        bindVars.orgId = input.orgId;
      }

      if (!input.includeExpired) {
        filters.push('i.expiresAt > @now');
        bindVars.now = new Date().toISOString();
      }

      const query = `
        FOR i IN user_invites
        FILTER ${filters.join(' AND ')}
        RETURN {
          email: i.email,
          orgId: i.orgId,
          orgName: i.orgName,
          role: i.role,
          invitedBy: i.invitedBy,
          createdAt: i.createdAt,
          expiresAt: i.expiresAt,
          expired: i.expiresAt < DATE_ISO8601(DATE_NOW())
        }
      `;

      const cursor = await db.query(query, bindVars);
      const invites = await cursor.all();

      return {
        success: true,
        count: invites.length,
        invites: invites
      };
    }
  }
];

export default userManagementTools;
