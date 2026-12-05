/**
 * Shared Authentication Module
 * Handles JWT authentication, token validation, and session management
 */

const Auth = {
    API_BASE: window.location.origin,

    /**
     * Get auth token from localStorage
     */
    getToken() {
        return localStorage.getItem('authToken');
    },

    /**
     * Set auth token in localStorage
     */
    setToken(token) {
        localStorage.setItem('authToken', token);
    },

    /**
     * Get current user from localStorage
     */
    getUser() {
        const userStr = localStorage.getItem('user');
        return userStr ? JSON.parse(userStr) : null;
    },

    /**
     * Set current user in localStorage
     */
    setUser(user) {
        localStorage.setItem('user', JSON.stringify(user));
    },

    /**
     * Get current org ID from authenticated user
     */
    getOrgId() {
        const user = this.getUser();
        // Use real org from user or window global
        return user?.orgId || window.REAL_ORG_ID || null;
    },

    /**
     * Check if user is authenticated
     * Validates token with backend
     */
    async checkAuthentication() {
        const token = this.getToken();

        if (!token) {
            console.warn('No auth token found');
            return false;
        }

        try {
            const response = await fetch(`${this.API_BASE}/api/auth/validate`, {
                headers: {
                    'Authorization': `Bearer ${token}`
                }
            });

            if (response.ok) {
                const data = await response.json();
                if (data.success) {
                    this.setUser(data.user);
                    return true;
                }
            }

            console.warn('Token validation failed');
            return false;

        } catch (error) {
            console.error('Auth check failed:', error);
            return false;
        }
    },

    /**
     * Require authentication on current page
     * Redirects to login if not authenticated
     */
    async requireAuth() {
        const isAuthenticated = await this.checkAuthentication();

        if (!isAuthenticated) {
            this.redirectToLogin();
            return false;
        }

        return true;
    },

    /**
     * Redirect to login page
     */
    redirectToLogin() {
        localStorage.removeItem('authToken');
        localStorage.removeItem('user');
        window.location.href = '/login.html';
    },

    /**
     * Logout user
     */
    logout() {
        localStorage.removeItem('authToken');
        localStorage.removeItem('user');
        window.location.href = '/login.html';
    },

    /**
     * Make authenticated fetch request
     * Automatically includes auth token in headers
     */
    async authenticatedFetch(url, options = {}) {
        const token = this.getToken();

        if (!token) {
            throw new Error('No authentication token available');
        }

        const headers = {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`,
            'X-Org-Id': this.getOrgId(),
            ...options.headers
        };

        const response = await fetch(url, {
            ...options,
            headers
        });

        // If 401 Unauthorized, redirect to login
        if (response.status === 401) {
            this.redirectToLogin();
            throw new Error('Authentication expired');
        }

        return response;
    },

    /**
     * Update user info display
     */
    updateUserDisplay(elementId = 'userInfo') {
        const user = this.getUser();
        const element = document.getElementById(elementId);

        if (element && user) {
            element.textContent = user.email || user.username || 'User';
        }
    }
};

// Export for use in other modules
window.Auth = Auth;
