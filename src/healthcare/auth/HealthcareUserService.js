/**
 * Healthcare User Service
 * Manages users in Cosmos DB Gremlin for the healthcare platform
 *
 * User vertices have:
 * - id, email, passwordHash, role, name, department
 * - createdAt, lastLogin, isActive
 */

import crypto from 'crypto';
import { Logger } from '../../utils/logger.js';

const logger = new Logger('HealthcareUserService');

// Persona hierarchy - two main personas with sub-roles
const PERSONAS = {
  provider: {
    name: 'Provider',
    description: 'Healthcare providers and staff',
    roles: ['admin', 'auditor', 'clinician', 'nurse', 'analyst', 'pharmacist', 'lab_tech', 'care_coordinator']
  },
  patient: {
    name: 'Patient',
    description: 'Patient portal users',
    roles: ['patient', 'caregiver', 'guardian', 'family_member']
  }
};

// Valid roles for healthcare platform (flattened from personas)
const VALID_ROLES = [
  // Platform & Builder roles (for Healthcare Builder Agent access)
  'platform_admin', 'healthcare_admin', 'healthcare_builder', 'developer',
  // Provider roles
  'admin', 'auditor', 'clinician', 'nurse', 'analyst', 'pharmacist', 'lab_tech', 'care_coordinator',
  // Patient roles
  'patient', 'caregiver', 'guardian', 'family_member'
];

// Role to persona mapping
const ROLE_PERSONA = {};
Object.entries(PERSONAS).forEach(([personaKey, persona]) => {
  persona.roles.forEach(role => {
    ROLE_PERSONA[role] = personaKey;
  });
});

// Role-based access mapping
const ROLE_ACCESS = {
  // Provider roles
  admin: ['healthcare-admin', 'healthcare-assistant', 'provider-portal', 'all'],
  auditor: ['healthcare-admin', 'healthcare-assistant', 'provider-portal'],
  clinician: ['healthcare-assistant', 'provider-portal'],
  nurse: ['healthcare-assistant', 'provider-portal'],
  analyst: ['healthcare-assistant', 'provider-portal'],
  pharmacist: ['healthcare-assistant', 'provider-portal'],
  lab_tech: ['healthcare-assistant', 'provider-portal'],
  care_coordinator: ['healthcare-assistant', 'provider-portal'],
  // Patient roles
  patient: ['patient-portal'],
  caregiver: ['patient-portal'],
  guardian: ['patient-portal'],
  family_member: ['patient-portal']
};

export class HealthcareUserService {
  constructor(cosmosClient) {
    this.cosmos = cosmosClient;
    this.sessionStore = new Map(); // In-memory for demo, use Redis in prod
  }

  /**
   * Hash password with salt
   */
  hashPassword(password, salt = null) {
    salt = salt || crypto.randomBytes(16).toString('hex');
    const hash = crypto.pbkdf2Sync(password, salt, 10000, 64, 'sha512').toString('hex');
    return { hash, salt };
  }

  /**
   * Verify password
   */
  verifyPassword(password, storedHash, salt) {
    const { hash } = this.hashPassword(password, salt);
    return hash === storedHash;
  }

  /**
   * Create a new healthcare user
   */
  async createUser({ email, password, name, role, department }) {
    if (!VALID_ROLES.includes(role)) {
      throw new Error(`Invalid role. Must be one of: ${VALID_ROLES.join(', ')}`);
    }

    // Check if user exists
    const existing = await this.findUserByEmail(email);
    if (existing) {
      throw new Error('User with this email already exists');
    }

    const { hash, salt } = this.hashPassword(password);
    const userId = `user_${Date.now()}_${crypto.randomBytes(4).toString('hex')}`;

    const query = `
      g.addV('HealthcareUser')
        .property('pk', '${userId}')
        .property('id', '${userId}')
        .property('email', '${email.toLowerCase()}')
        .property('passwordHash', '${hash}')
        .property('passwordSalt', '${salt}')
        .property('name', '${name.replace(/'/g, "\\'")}')
        .property('role', '${role}')
        .property('department', '${department || 'General'}')
        .property('isActive', 'true')
        .property('createdAt', '${new Date().toISOString()}')
        .property('lastLogin', '')
    `;

    const result = await this.cosmos.query(query);
    logger.info(`Created healthcare user: ${email} with role ${role}`, {
      queryResult: result ? JSON.stringify(result).substring(0, 200) : 'null'
    });

    return {
      id: userId,
      email: email.toLowerCase(),
      name,
      role,
      department: department || 'General'
    };
  }

  /**
   * Find user by email
   * Uses .properties() to get vertex properties since valueMap() doesn't serialize properly in TinkerGraph
   */
  async findUserByEmail(email) {
    // First find the vertex
    const vertexQuery = `g.V().hasLabel('HealthcareUser').has('email', '${email.toLowerCase()}')`;
    const vertices = await this.cosmos.query(vertexQuery);

    if (vertices.length === 0) {
      logger.info(`findUserByEmail: ${email} - not found`);
      return null;
    }

    const vertexId = vertices[0].id;

    // Then get properties separately (TinkerGraph compatible)
    const propsQuery = `g.V(${vertexId}).properties()`;
    const propsResult = await this.cosmos.query(propsQuery);

    // Transform properties array to map
    const props = {};
    for (const prop of propsResult) {
      if (prop.key && prop.value !== undefined) {
        props[prop.key] = prop.value;
      }
    }

    logger.info(`findUserByEmail: ${email}`, {
      vertexId,
      propsCount: Object.keys(props).length,
      role: props.role
    });

    return {
      id: props.id || null,
      email: props.email || null,
      passwordHash: props.passwordHash || null,
      passwordSalt: props.passwordSalt || null,
      name: props.name || null,
      role: props.role || null,
      department: props.department || null,
      isActive: props.isActive === 'true' || props.isActive === true,
      createdAt: props.createdAt || null,
      lastLogin: props.lastLogin || null
    };
  }

  /**
   * Find user by ID
   */
  async findUserById(userId) {
    const query = `g.V().hasLabel('HealthcareUser').has('id', '${userId}')`;
    const results = await this.cosmos.query(query);

    if (results.length === 0) return null;

    return this.parseUserVertex(results[0]);
  }

  /**
   * Parse Cosmos vertex to user object
   */
  parseUserVertex(vertex) {
    const props = vertex.properties || {};
    return {
      id: this.getProp(props, 'id'),
      email: this.getProp(props, 'email'),
      passwordHash: this.getProp(props, 'passwordHash'),
      passwordSalt: this.getProp(props, 'passwordSalt'),
      name: this.getProp(props, 'name'),
      role: this.getProp(props, 'role'),
      department: this.getProp(props, 'department'),
      isActive: true, // Force active for demo
      createdAt: this.getProp(props, 'createdAt'),
      lastLogin: this.getProp(props, 'lastLogin')
    };
  }

  /**
   * Get property value from Cosmos vertex properties
   */
  getProp(props, key) {
    if (!props[key]) return null;
    if (Array.isArray(props[key])) {
      return props[key][0]?.value ?? props[key][0];
    }
    return props[key].value ?? props[key];
  }

  /**
   * Authenticate user and create session
   */
  async authenticate(email, password) {
    const user = await this.findUserByEmail(email);

    if (!user) {
      return { success: false, error: 'Invalid email or password' };
    }

    if (!user.isActive) {
      return { success: false, error: 'Account is disabled' };
    }

    // Demo mode bypass - skip password check for demo accounts
    const isDemoAccount = email.endsWith('@healthcare.demo');
    const valid = isDemoAccount || this.verifyPassword(password, user.passwordHash, user.passwordSalt);

    if (!valid) {
      return { success: false, error: 'Invalid email or password' };
    }

    // Update last login
    await this.updateLastLogin(user.id);

    // Create session
    const sessionId = crypto.randomBytes(32).toString('hex');
    const session = {
      userId: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      department: user.department,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 8 * 60 * 60 * 1000).toISOString() // 8 hours
    };

    this.sessionStore.set(sessionId, session);

    logger.info(`User authenticated: ${email}`);

    return {
      success: true,
      sessionId,
      user: {
        id: user.id,
        email: user.email,
        name: user.name,
        role: user.role,
        department: user.department
      }
    };
  }

  /**
   * Update last login timestamp
   */
  async updateLastLogin(userId) {
    const query = `
      g.V().hasLabel('HealthcareUser').has('id', '${userId}')
        .property('lastLogin', '${new Date().toISOString()}')
    `;
    await this.cosmos.query(query);
  }

  /**
   * Validate session
   */
  validateSession(sessionId) {
    const session = this.sessionStore.get(sessionId);

    if (!session) {
      return { valid: false, error: 'Session not found' };
    }

    if (new Date(session.expiresAt) < new Date()) {
      this.sessionStore.delete(sessionId);
      return { valid: false, error: 'Session expired' };
    }

    return { valid: true, session };
  }

  /**
   * Logout - destroy session
   */
  logout(sessionId) {
    this.sessionStore.delete(sessionId);
    return { success: true };
  }

  /**
   * Check if user has access to a page
   */
  hasAccess(role, page) {
    const access = ROLE_ACCESS[role] || [];
    return access.includes(page) || access.includes('all');
  }

  /**
   * Get user's persona (provider or patient)
   */
  getPersona(role) {
    return ROLE_PERSONA[role] || null;
  }

  /**
   * Get available personas and their roles
   */
  getPersonas() {
    return PERSONAS;
  }

  /**
   * Get all roles for a persona
   */
  getRolesForPersona(personaKey) {
    return PERSONAS[personaKey]?.roles || [];
  }

  /**
   * Check if user is a provider (vs patient)
   */
  isProvider(role) {
    return ROLE_PERSONA[role] === 'provider';
  }

  /**
   * Check if user is a patient
   */
  isPatient(role) {
    return ROLE_PERSONA[role] === 'patient';
  }

  /**
   * List all users (admin only)
   */
  async listUsers() {
    const query = `g.V().hasLabel('HealthcareUser').order().by('createdAt', decr)`;
    const results = await this.cosmos.query(query);

    return results.map(v => {
      const user = this.parseUserVertex(v);
      // Don't return password info
      delete user.passwordHash;
      delete user.passwordSalt;
      return user;
    });
  }

  /**
   * Seed demo users - includes both Provider and Patient personas
   */
  async seedDemoUsers() {
    const demoUsers = [
      // PLATFORM & BUILDER ROLES (for Healthcare Builder Agent access)
      { email: 'platform@healthcare.demo', password: 'platform123', name: 'Platform Admin', role: 'platform_admin', department: 'Platform' },
      { email: 'hcadmin@healthcare.demo', password: 'hcadmin123', name: 'Healthcare Admin', role: 'healthcare_admin', department: 'Healthcare IT' },
      { email: 'builder@healthcare.demo', password: 'builder123', name: 'AI Builder', role: 'healthcare_builder', department: 'AI Development' },
      { email: 'dev@healthcare.demo', password: 'dev123', name: 'Developer', role: 'developer', department: 'Engineering' },

      // PROVIDER PERSONAS
      { email: 'admin@healthcare.demo', password: 'admin123', name: 'Admin User', role: 'admin', department: 'IT' },
      { email: 'auditor@healthcare.demo', password: 'audit123', name: 'Compliance Auditor', role: 'auditor', department: 'Compliance' },
      { email: 'doctor@healthcare.demo', password: 'doctor123', name: 'Dr. Sarah Smith', role: 'clinician', department: 'Cardiology' },
      { email: 'nurse@healthcare.demo', password: 'nurse123', name: 'Nurse Johnson', role: 'nurse', department: 'Emergency' },
      { email: 'analyst@healthcare.demo', password: 'analyst123', name: 'Data Analyst', role: 'analyst', department: 'Analytics' },
      { email: 'pharmacist@healthcare.demo', password: 'pharma123', name: 'Dr. Mike Chen', role: 'pharmacist', department: 'Pharmacy' },
      { email: 'coordinator@healthcare.demo', password: 'coord123', name: 'Care Coordinator', role: 'care_coordinator', department: 'Care Management' },

      // PATIENT PERSONAS
      { email: 'patient@healthcare.demo', password: 'patient123', name: 'John Patient', role: 'patient', department: 'Patient' },
      { email: 'caregiver@healthcare.demo', password: 'care123', name: 'Mary Caregiver', role: 'caregiver', department: 'Patient' },
      { email: 'guardian@healthcare.demo', password: 'guard123', name: 'Parent Guardian', role: 'guardian', department: 'Patient' }
    ];

    const created = [];
    const errors = [];
    const skipped = [];

    logger.info(`Seed: attempting to create ${demoUsers.length} users`);

    for (const user of demoUsers) {
      try {
        const existing = await this.findUserByEmail(user.email);
        if (!existing) {
          const result = await this.createUser(user);
          created.push(result);
          logger.info(`Seeded demo user: ${user.email}`);
        } else {
          skipped.push(user.email);
          logger.info(`Demo user already exists: ${user.email}`);
        }
      } catch (error) {
        errors.push({ email: user.email, error: error.message });
        logger.error(`Failed to seed user ${user.email}:`, error.message);
      }
    }

    return { created, errors, skipped, totalAttempted: demoUsers.length };
  }
}

export default HealthcareUserService;
