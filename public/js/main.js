/**
 * Main Application Entry Point
 *
 * Initializes services, router, and components
 */

import { ApiService } from './services/ApiService.js';
import { AuthService } from './services/AuthService.js';
import { StateService } from './services/StateService.js';
import { Router } from './core/Router.js';
import { TechnicalDebt } from './components/TechnicalDebt.js';
import { LabelMismatch } from './components/LabelMismatch.js';

// Initialize on DOM ready
document.addEventListener('DOMContentLoaded', async () => {
  try {
    await initializeApp();
  } catch (error) {
    console.error('Application initialization failed:', error);
    showInitializationError(error);
  }
});

async function initializeApp() {
  console.log('Initializing Metalligence Platform...');

  // ============================================================================
  // Initialize Services
  // ============================================================================

  const authService = new AuthService();
  const apiService = new ApiService(authService);
  const stateService = new StateService();

  // Services object to inject into components
  const services = {
    api: apiService,
    auth: authService,
    state: stateService
  };

  // ============================================================================
  // Check Authentication
  // ============================================================================

  // For development, we allow access without strict authentication
  await authService.checkAuthentication();

  // ============================================================================
  // Initialize Org Context & Load Workflow Cache
  // ============================================================================

  await initializeOrgContext(apiService);
  await loadWorkflowCache(apiService);

  // ============================================================================
  // Initialize Router
  // ============================================================================

  const router = new Router();
  const contentContainer = document.getElementById('content');

  if (!contentContainer) {
    throw new Error('Content container not found');
  }

  router.setContainer(contentContainer);

  // ============================================================================
  // Register Routes
  // ============================================================================

  // Register all component routes
  router.register('techdebt', TechnicalDebt, services);
  router.register('labels', LabelMismatch, services);

  // TODO: Register other components as they're migrated
  // router.register('workflow', WorkflowDiscovery, services);
  // router.register('ai-assistant', AIAssistant, services);

  // ============================================================================
  // Setup Navigation
  // ============================================================================

  setupNavigation(router);

  // ============================================================================
  // Setup User Info & Logout
  // ============================================================================

  setupUserInfo(authService);

  // ============================================================================
  // Start Router
  // ============================================================================

  await router.start();

  console.log('Metalligence Platform initialized successfully');
}

async function initializeOrgContext(apiService) {
  try {
    const result = await apiService.get('/org/context');
    if (result.success && result.data.orgId) {
      window.REAL_ORG_ID = result.data.orgId;
      console.log('✅ Real Organization ID loaded:', window.REAL_ORG_ID);
    }
  } catch (error) {
    console.warn('⚠️ Failed to load org context, using fallback');
  }
}

async function loadWorkflowCache(apiService) {
  try {
    console.log('📦 Loading workflow cache...');
    // Load workflow summary to populate cache
    const result = await apiService.get('/workflows/fast?includeInactive=false');
    if (result.success) {
      console.log(`✅ Workflow cache loaded: ${result.data?.activeRules || 0} active rules`);
    }
  } catch (error) {
    console.warn('⚠️ Failed to load workflow cache:', error.message);
  }
}

function setupNavigation(router) {
  // Add click handlers to navigation tabs (only enabled ones)
  document.querySelectorAll('[data-tab]:not(.disabled)').forEach(tab => {
    tab.addEventListener('click', (e) => {
      e.preventDefault();
      const route = tab.dataset.tab;
      router.navigate(route);
    });
  });
}

function setupUserInfo(authService) {
  // Display system health
  const systemHealthEl = document.getElementById('systemHealth');
  if (systemHealthEl) {
    systemHealthEl.innerHTML = `
      <span class="status-indicator" style="background-color: #28a745;"></span>
      <small>Online</small>
    `;
  }

  // Org selector already has default org
  const orgSelector = document.getElementById('orgSelector');
  if (orgSelector) {
    orgSelector.addEventListener('change', (e) => {
      // Handle org change if needed
      console.log('Org changed to:', e.target.value);
    });
  }
}

function showInitializationError(error) {
  const container = document.getElementById('content');
  if (container) {
    container.innerHTML = `
      <div class="alert alert-danger" role="alert">
        <h4 class="alert-heading"><i class="bi bi-exclamation-triangle"></i> Initialization Error</h4>
        <p>Failed to initialize the application:</p>
        <pre>${error.message}</pre>
        <hr>
        <p class="mb-0">Please refresh the page or contact support if the problem persists.</p>
      </div>
    `;
  }
}
