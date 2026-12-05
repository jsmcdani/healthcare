// src/utils/validation.js
// Production-ready validation utilities for auth and user management

/**
 * Validate email format
 * @param {string} email
 * @returns {boolean}
 */
export function isValidEmail(email) {
  if (!email || typeof email !== 'string') return false;

  // RFC 5322 compliant email regex
  const emailRegex = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)*$/;

  if (!emailRegex.test(email)) return false;
  if (email.length > 254) return false; // Max email length per RFC

  return true;
}

/**
 * Validate password strength
 * @param {string} password
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validatePassword(password) {
  const errors = [];

  if (!password || typeof password !== 'string') {
    return { valid: false, errors: ['Password is required'] };
  }

  if (password.length < 8) {
    errors.push('Password must be at least 8 characters');
  }

  if (password.length > 128) {
    errors.push('Password must be less than 128 characters');
  }

  if (!/[a-z]/.test(password)) {
    errors.push('Password must contain at least one lowercase letter');
  }

  if (!/[A-Z]/.test(password)) {
    errors.push('Password must contain at least one uppercase letter');
  }

  if (!/[0-9]/.test(password)) {
    errors.push('Password must contain at least one number');
  }

  // Optional: require special character for higher security
  // if (!/[!@#$%^&*(),.?":{}|<>]/.test(password)) {
  //   errors.push('Password must contain at least one special character');
  // }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Validate username format
 * @param {string} username
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateUsername(username) {
  const errors = [];

  if (!username || typeof username !== 'string') {
    return { valid: false, errors: ['Username is required'] };
  }

  // If username is an email, validate as email
  if (username.includes('@')) {
    if (!isValidEmail(username)) {
      errors.push('Invalid email format');
    }
    return { valid: errors.length === 0, errors };
  }

  // Otherwise validate as username
  if (username.length < 3) {
    errors.push('Username must be at least 3 characters');
  }

  if (username.length > 50) {
    errors.push('Username must be less than 50 characters');
  }

  if (!/^[a-zA-Z0-9._-]+$/.test(username)) {
    errors.push('Username can only contain letters, numbers, dots, underscores, and hyphens');
  }

  if (/^[._-]/.test(username) || /[._-]$/.test(username)) {
    errors.push('Username cannot start or end with a special character');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Sanitize user input to prevent XSS
 * @param {string} input
 * @returns {string}
 */
export function sanitizeInput(input) {
  if (!input || typeof input !== 'string') return '';

  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#x27;')
    .trim();
}

/**
 * Validate name (first name, last name, display name)
 * @param {string} name
 * @returns {{ valid: boolean, errors: string[] }}
 */
export function validateName(name) {
  const errors = [];

  if (!name || typeof name !== 'string') {
    return { valid: false, errors: ['Name is required'] };
  }

  const trimmed = name.trim();

  if (trimmed.length < 1) {
    errors.push('Name is required');
  }

  if (trimmed.length > 100) {
    errors.push('Name must be less than 100 characters');
  }

  // Allow letters, spaces, hyphens, apostrophes (for names like O'Brien, Mary-Jane)
  if (!/^[a-zA-Z\s'-]+$/.test(trimmed)) {
    errors.push('Name can only contain letters, spaces, hyphens, and apostrophes');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Check if password is in common password list
 * @param {string} password
 * @returns {boolean}
 */
export function isCommonPassword(password) {
  const commonPasswords = [
    'password', 'password1', 'password123', '123456', '12345678', '123456789',
    'qwerty', 'abc123', 'monkey', 'master', 'dragon', 'letmein', 'login',
    'admin', 'welcome', 'iloveyou', 'sunshine', 'princess', 'football',
    'baseball', 'passw0rd', 'shadow', 'superman', 'qwerty123', 'michael',
    'Password1', 'Password123', 'Admin123', 'Welcome1', 'Qwerty123'
  ];

  return commonPasswords.includes(password) ||
         commonPasswords.includes(password.toLowerCase());
}

/**
 * Full password validation including common password check
 * @param {string} password
 * @param {string} username - optional, to check password doesn't contain username
 * @returns {{ valid: boolean, errors: string[], strength: 'weak'|'medium'|'strong' }}
 */
export function validatePasswordFull(password, username = null) {
  const result = validatePassword(password);

  if (isCommonPassword(password)) {
    result.errors.push('Password is too common, please choose a stronger password');
    result.valid = false;
  }

  if (username && password.toLowerCase().includes(username.toLowerCase())) {
    result.errors.push('Password cannot contain your username');
    result.valid = false;
  }

  // Calculate strength
  let strength = 'weak';
  if (result.valid) {
    let score = 0;
    if (password.length >= 12) score++;
    if (password.length >= 16) score++;
    if (/[!@#$%^&*(),.?":{}|<>]/.test(password)) score++;
    if (/[0-9].*[0-9]/.test(password)) score++; // Multiple numbers

    if (score >= 3) strength = 'strong';
    else if (score >= 1) strength = 'medium';
  }

  return {
    ...result,
    strength
  };
}

export default {
  isValidEmail,
  validatePassword,
  validatePasswordFull,
  validateUsername,
  validateName,
  sanitizeInput,
  isCommonPassword
};
