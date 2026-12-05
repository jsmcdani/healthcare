/**
 * Component - Base class for all UI components
 *
 * Provides:
 * - Lifecycle methods (init, mount, unmount, destroy)
 * - Event handling
 * - Service injection
 * - Clean DOM manipulation
 *
 * Usage:
 *   class MyComponent extends Component {
 *     constructor(container, services) {
 *       super(container, services);
 *     }
 *
 *     async init() {
 *       // Component initialization
 *     }
 *
 *     render() {
 *       return `<div>My Component HTML</div>`;
 *     }
 *   }
 */

export class Component {
  constructor(container, services = {}) {
    if (!container) {
      throw new Error('Component requires a container element');
    }

    this.container = container;
    this.services = services;
    this.mounted = false;
    this.destroyed = false;
    this.eventListeners = [];
    this.subscriptions = [];

    // Extract common services for easy access
    this.api = services.api;
    this.auth = services.auth;
    this.state = services.state;
  }

  /**
   * Initialize component (async setup)
   * Override this in subclasses
   */
  async init() {
    // Override in subclass
  }

  /**
   * Render component HTML
   * Override this in subclasses
   */
  render() {
    return '';
  }

  /**
   * Mount component to DOM
   */
  async mount() {
    if (this.mounted) {
      console.warn('Component already mounted');
      return;
    }

    try {
      // Initialize component
      await this.init();

      // Render HTML
      const html = this.render();
      this.container.innerHTML = html;

      // Attach event listeners
      this.attachEventListeners();

      // Component-specific post-mount logic
      await this.onMount();

      this.mounted = true;
    } catch (error) {
      console.error('Component mount failed:', error);
      throw error;
    }
  }

  /**
   * Post-mount lifecycle hook
   * Override in subclasses
   */
  async onMount() {
    // Override in subclass
  }

  /**
   * Unmount component from DOM
   */
  unmount() {
    if (!this.mounted) {
      return;
    }

    // Component-specific cleanup
    this.onUnmount();

    // Remove all event listeners
    this.removeEventListeners();

    // Unsubscribe from all state changes
    this.unsubscribeAll();

    // Clear container
    this.container.innerHTML = '';

    this.mounted = false;
  }

  /**
   * Pre-unmount lifecycle hook
   * Override in subclasses
   */
  onUnmount() {
    // Override in subclass
  }

  /**
   * Destroy component permanently
   */
  destroy() {
    this.unmount();
    this.destroyed = true;
    this.services = null;
  }

  /**
   * Re-render component
   */
  async rerender() {
    if (!this.mounted) {
      return;
    }

    // Save scroll position
    const scrollTop = this.container.scrollTop;

    // Remove event listeners (will be re-attached)
    this.removeEventListeners();

    // Render new HTML
    const html = this.render();
    this.container.innerHTML = html;

    // Re-attach event listeners
    this.attachEventListeners();

    // Restore scroll position
    this.container.scrollTop = scrollTop;
  }

  /**
   * Attach event listeners
   * Override in subclasses to add component-specific listeners
   */
  attachEventListeners() {
    // Override in subclass
  }

  /**
   * Add event listener with automatic cleanup
   */
  addEventListener(element, event, handler, options) {
    if (!element) {
      console.warn('Cannot add event listener to null element');
      return;
    }

    element.addEventListener(event, handler, options);

    // Track for cleanup
    this.eventListeners.push({ element, event, handler, options });
  }

  /**
   * Remove all event listeners
   */
  removeEventListeners() {
    this.eventListeners.forEach(({ element, event, handler, options }) => {
      element.removeEventListener(event, handler, options);
    });

    this.eventListeners = [];
  }

  /**
   * Subscribe to state changes with automatic cleanup
   */
  subscribe(key, callback) {
    if (!this.state) {
      console.warn('StateService not available');
      return () => {};
    }

    const unsubscribe = this.state.subscribe(key, callback);
    this.subscriptions.push(unsubscribe);

    return unsubscribe;
  }

  /**
   * Unsubscribe from all state changes
   */
  unsubscribeAll() {
    this.subscriptions.forEach(unsubscribe => unsubscribe());
    this.subscriptions = [];
  }

  /**
   * Query selector within component
   */
  $(selector) {
    return this.container.querySelector(selector);
  }

  /**
   * Query selector all within component
   */
  $$(selector) {
    return this.container.querySelectorAll(selector);
  }

  /**
   * Show element
   */
  show(selector) {
    const el = typeof selector === 'string' ? this.$(selector) : selector;
    if (el) el.classList.remove('d-none');
  }

  /**
   * Hide element
   */
  hide(selector) {
    const el = typeof selector === 'string' ? this.$(selector) : selector;
    if (el) el.classList.add('d-none');
  }

  /**
   * Toggle element visibility
   */
  toggle(selector) {
    const el = typeof selector === 'string' ? this.$(selector) : selector;
    if (el) el.classList.toggle('d-none');
  }

  /**
   * Show loading state
   */
  showLoading(message = 'Loading...') {
    // Override in subclass or use default implementation
    const loadingHTML = `
      <div class="text-center py-5">
        <div class="spinner-border text-primary" role="status">
          <span class="visually-hidden">${message}</span>
        </div>
        <p class="mt-2">${message}</p>
      </div>
    `;

    this.container.innerHTML = loadingHTML;
  }

  /**
   * Show error state
   */
  showError(error) {
    const errorHTML = `
      <div class="alert alert-danger" role="alert">
        <h5><i class="bi bi-exclamation-triangle"></i> Error</h5>
        <p>${error.message || error}</p>
      </div>
    `;

    this.container.innerHTML = errorHTML;
  }

  /**
   * Emit custom event
   */
  emit(eventName, detail = {}) {
    const event = new CustomEvent(eventName, {
      detail,
      bubbles: true,
      cancelable: true
    });

    this.container.dispatchEvent(event);
  }

  /**
   * Listen for custom events
   */
  on(eventName, handler) {
    this.addEventListener(this.container, eventName, handler);
  }
}
