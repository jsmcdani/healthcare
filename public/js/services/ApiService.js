/**
 * ApiService - Centralized API communication
 *
 * All API calls go through this service to ensure:
 * - Consistent error handling
 * - Automatic auth headers
 * - Request/response logging
 * - No duplicate API logic across components
 */

export class ApiService {
  constructor(authService) {
    this.authService = authService;
    this.baseURL = '/api';
  }

  /**
   * Generic fetch wrapper with auth and error handling
   */
  async request(endpoint, options = {}) {
    const url = endpoint.startsWith('http') ? endpoint : `${this.baseURL}${endpoint}`;

    // Add auth headers
    const headers = {
      'Content-Type': 'application/json',
      ...this.getAuthHeaders(),
      ...options.headers
    };

    const config = {
      ...options,
      headers
    };

    console.log('[ApiService] Fetching:', url);
    console.log('[ApiService] Config:', JSON.stringify(config, null, 2));

    try {
      console.log('[ApiService] Calling fetch...');

      const response = await fetch(url, config);
      console.log('[ApiService] Response received, status:', response.status);

      // Handle auth errors
      if (response.status === 401) {
        this.authService.logout();
        throw new Error('Session expired. Please login again.');
      }

      console.log('[ApiService] Parsing JSON...');
      const data = await response.json();
      console.log('[ApiService] JSON parsed:', data);

      if (!response.ok) {
        throw new Error(data.error || `HTTP ${response.status}: ${response.statusText}`);
      }

      return data;
    } catch (error) {
      console.error(`[ApiService] ERROR in ${endpoint}:`, error);
      console.error('[ApiService] Error message:', error.message);
      console.error('[ApiService] Error stack:', error.stack);
      throw error;
    }
  }

  /**
   * GET request
   */
  async get(endpoint, params = {}) {
    const queryString = new URLSearchParams(params).toString();
    const url = queryString ? `${endpoint}?${queryString}` : endpoint;

    return this.request(url, { method: 'GET' });
  }

  /**
   * POST request
   */
  async post(endpoint, body = {}) {
    return this.request(endpoint, {
      method: 'POST',
      body: JSON.stringify(body)
    });
  }

  /**
   * PUT request
   */
  async put(endpoint, body = {}) {
    return this.request(endpoint, {
      method: 'PUT',
      body: JSON.stringify(body)
    });
  }

  /**
   * DELETE request
   */
  async delete(endpoint) {
    return this.request(endpoint, { method: 'DELETE' });
  }

  /**
   * Get auth headers for current user
   */
  getAuthHeaders() {
    const token = this.authService.getToken();
    const orgId = this.authService.getOrgId();

    console.log('[ApiService] Auth - token:', !!token, 'orgId:', orgId);

    const headers = {};

    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }

    if (orgId) {
      headers['X-Org-Id'] = orgId;
    }

    return headers;
  }

  // ============================================================================
  // TECHNICAL DEBT API
  // ============================================================================

  async getTechnicalDebtSummary(orgId) {
    return this.get('/technical-debt/summary', { orgId });
  }

  async getBrittleComponents() {
    return this.get('/technical-debt/brittle-components');
  }

  async getFieldSprawl() {
    return this.get('/technical-debt/field-sprawl');
  }

  async getOrphanedFields(maxResults = 50) {
    return this.get('/technical-debt/orphaned-fields', { maxResults });
  }

  async getComplexFormulas(minComplexity = 3) {
    return this.get('/technical-debt/complex-formulas', { minComplexity });
  }

  async getHighCoupling(threshold = 10) {
    return this.get('/technical-debt/high-coupling', { threshold });
  }

  async getCircularDependencies() {
    return this.get('/technical-debt/circular-dependencies');
  }

  async getTechnicalDebtRecommendations(debtItem) {
    console.log('[ApiService] Posting to /technical-debt/recommend with:', debtItem);
    try {
      const result = await this.post('/technical-debt/recommend', debtItem);
      console.log('[ApiService] Got result:', result);
      return result;
    } catch (error) {
      console.error('[ApiService] Error:', error);
      throw error;
    }
  }

  async getHavenStatus() {
    return this.get('/technical-debt/haven-status');
  }

  /**
   * Parallel fetch for all tech debt data
   */
  async analyzeTechnicalDebt() {
    const [brittle, fieldSprawl, orphaned, complexFormulas, highCoupling, circularDeps] =
      await Promise.all([
        this.getBrittleComponents(),
        this.getFieldSprawl(),
        this.getOrphanedFields(),
        this.getComplexFormulas(),
        this.getHighCoupling(),
        this.getCircularDependencies()
      ]);

    return {
      brittle: brittle.data || [],
      fieldSprawl: fieldSprawl.data || [],
      orphaned: orphaned.data || [],
      complexFormulas: complexFormulas.data || [],
      highCoupling: highCoupling.data || [],
      circularDeps: circularDeps.data
    };
  }

  // ============================================================================
  // WORKFLOW API
  // ============================================================================

  async discoverWorkflows(orgId) {
    return this.post('/workflows/discover', { orgId });
  }

  async getWorkflowDetails(workflowId, orgId) {
    return this.get(`/workflows/${workflowId}`, { orgId });
  }

  async convertWorkflowToFlow(workflowId, orgId) {
    return this.post('/workflows/convert-to-flow', { workflowId, orgId });
  }

  async analyzeCoalescing(objectName, orgId) {
    return this.post('/workflows/coalesce/analyze', { objectName, orgId });
  }

  async transformCoalescingGroups(groups, orgId) {
    return this.post('/workflows/coalesce/transform', { groups, orgId });
  }

  // ============================================================================
  // LABEL MISMATCH API
  // ============================================================================

  async analyzeLabelMismatches(orgId) {
    return this.post('/labels/analyze', { orgId });
  }

  // ============================================================================
  // AI ASSISTANT API
  // ============================================================================

  async queryAIAssistant(query, context, orgId) {
    return this.post('/ai/query', { query, context, orgId });
  }
}
