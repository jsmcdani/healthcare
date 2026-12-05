/**
 * Router - Simple hash-based client-side router
 *
 * Handles navigation between tabs/components without page reload
 */

export class Router {
  constructor() {
    this.routes = new Map();
    this.currentRoute = null;
    this.currentComponent = null;
    this.container = null;

    // Listen for hash changes
    window.addEventListener('hashchange', () => this.handleHashChange());
  }

  /**
   * Register a route
   */
  register(path, componentClass, services) {
    this.routes.set(path, { componentClass, services });
  }

  /**
   * Set the container element for rendering components
   */
  setContainer(container) {
    this.container = container;
  }

  /**
   * Navigate to a route
   */
  navigate(path) {
    window.location.hash = path;
  }

  /**
   * Get current route from hash
   */
  getCurrentRoute() {
    const hash = window.location.hash.slice(1); // Remove #
    return hash || 'techdebt'; // Default to techdebt tab (only one migrated so far)
  }

  /**
   * Handle hash change event
   */
  async handleHashChange() {
    const route = this.getCurrentRoute();

    // Unmount current component
    if (this.currentComponent) {
      this.currentComponent.unmount();
      this.currentComponent = null;
    }

    // Get route config
    const routeConfig = this.routes.get(route);

    if (!routeConfig) {
      console.warn(`Route not found: ${route}`);
      this.showNotFound();
      return;
    }

    // Mount new component
    try {
      const { componentClass, services } = routeConfig;
      this.currentComponent = new componentClass(this.container, services);
      await this.currentComponent.mount();
      this.currentRoute = route;

      // Update active tab
      this.updateActiveTab(route);

    } catch (error) {
      console.error('Route navigation error:', error);
      this.showError(error);
    }
  }

  /**
   * Update active tab in navigation
   */
  updateActiveTab(route) {
    // Remove active class from all tabs
    document.querySelectorAll('[data-tab]').forEach(tab => {
      tab.classList.remove('active');
    });

    // Add active class to current tab
    const activeTab = document.querySelector(`[data-tab="${route}"]`);
    if (activeTab) {
      activeTab.classList.add('active');
    }
  }

  /**
   * Start router (initial load)
   */
  async start() {
    await this.handleHashChange();
  }

  /**
   * Show 404 page
   */
  showNotFound() {
    if (this.container) {
      this.container.innerHTML = `
        <div class="alert alert-warning">
          <h4>Page Not Found</h4>
          <p>The requested page could not be found.</p>
        </div>
      `;
    }
  }

  /**
   * Show error page
   */
  showError(error) {
    if (this.container) {
      this.container.innerHTML = `
        <div class="alert alert-danger">
          <h4>Error</h4>
          <p>${error.message}</p>
        </div>
      `;
    }
  }
}
