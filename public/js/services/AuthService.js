/**
 * AuthService - Centralized authentication management
 *
 * Handles:
 * - Login/logout
 * - Token storage
 * - Current user state
 * - Org context
 */

export class AuthService {
  constructor() {
    this.currentUser = null;
    this.token = null;
    this.orgId = null;
    this.listeners = [];

    // Load from localStorage on init
    this.loadFromStorage();
  }

  /**
   * Load auth state from localStorage
   */
  loadFromStorage() {
    this.token = localStorage.getItem('authToken');
    const userStr = localStorage.getItem('currentUser');

    if (userStr) {
      try {
        this.currentUser = JSON.parse(userStr);
        this.orgId = this.currentUser?.orgId || window.REAL_ORG_ID || null;
      } catch (error) {
        console.error('Failed to parse user from localStorage:', error);
        this.clearStorage();
      }
    } else {
      // Fetch real org from window or API
      this.orgId = window.REAL_ORG_ID || null;
      // If null, application should fetch from /api/org/context
    }
  }

  /**
   * Save auth state to localStorage
   */
  saveToStorage() {
    if (this.token) {
      localStorage.setItem('authToken', this.token);
    }

    if (this.currentUser) {
      localStorage.setItem('currentUser', JSON.stringify(this.currentUser));
    }
  }

  /**
   * Clear auth state from localStorage
   */
  clearStorage() {
    localStorage.removeItem('authToken');
    localStorage.removeItem('currentUser');
    this.token = null;
    this.currentUser = null;
  }

  /**
   * Login user
   */
  login(user, token) {
    this.currentUser = user;
    this.token = token;
    this.orgId = user.orgId || window.REAL_ORG_ID || null;

    this.saveToStorage();
    this.notifyListeners('login', user);
  }

  /**
   * Logout user
   */
  logout() {
    const wasLoggedIn = this.isAuthenticated();

    this.clearStorage();
    this.notifyListeners('logout');

    if (wasLoggedIn) {
      // Redirect to login
      window.location.href = '/login.html';
    }
  }

  /**
   * Check if user is authenticated
   */
  isAuthenticated() {
    return !!this.token;
  }

  /**
   * Get current user
   */
  getCurrentUser() {
    return this.currentUser;
  }

  /**
   * Get auth token
   */
  getToken() {
    return this.token;
  }

  /**
   * Get current org ID
   */
  getOrgId() {
    return this.orgId;
  }

  /**
   * Set org ID (for switching orgs)
   */
  setOrgId(orgId) {
    this.orgId = orgId;
    if (this.currentUser) {
      this.currentUser.orgId = orgId;
      this.saveToStorage();
    }
    this.notifyListeners('orgChange', orgId);
  }

  /**
   * Subscribe to auth changes
   */
  subscribe(callback) {
    this.listeners.push(callback);

    // Return unsubscribe function
    return () => {
      this.listeners = this.listeners.filter(cb => cb !== callback);
    };
  }

  /**
   * Notify all listeners of auth changes
   */
  notifyListeners(event, data) {
    this.listeners.forEach(callback => {
      try {
        callback(event, data);
      } catch (error) {
        console.error('Auth listener error:', error);
      }
    });
  }

  /**
   * Check authentication on page load
   * Redirects to login if not authenticated
   */
  async checkAuthentication() {
    if (!this.isAuthenticated()) {
      // For development, allow access without auth
      console.warn('No authentication token found');
      return false;
    }

    // TODO: Validate token with backend
    return true;
  }
}
