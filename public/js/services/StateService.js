/**
 * StateService - Centralized state management
 *
 * Simple event-driven state store for sharing data between components
 * without global variables or tight coupling.
 *
 * Usage:
 *   stateService.set('techDebt', data);
 *   stateService.get('techDebt');
 *   stateService.subscribe('techDebt', (data) => { ... });
 */

export class StateService {
  constructor() {
    this.state = new Map();
    this.listeners = new Map();
  }

  /**
   * Set state value and notify subscribers
   */
  set(key, value) {
    const oldValue = this.state.get(key);
    this.state.set(key, value);

    // Notify listeners
    this.notify(key, value, oldValue);
  }

  /**
   * Get state value
   */
  get(key, defaultValue = null) {
    return this.state.has(key) ? this.state.get(key) : defaultValue;
  }

  /**
   * Check if state has key
   */
  has(key) {
    return this.state.has(key);
  }

  /**
   * Delete state key
   */
  delete(key) {
    const hadKey = this.state.has(key);
    this.state.delete(key);

    if (hadKey) {
      this.notify(key, undefined, this.state.get(key));
    }
  }

  /**
   * Clear all state
   */
  clear() {
    this.state.clear();
    this.listeners.clear();
  }

  /**
   * Subscribe to state changes for a specific key
   */
  subscribe(key, callback) {
    if (!this.listeners.has(key)) {
      this.listeners.set(key, []);
    }

    this.listeners.get(key).push(callback);

    // Return unsubscribe function
    return () => {
      const callbacks = this.listeners.get(key);
      if (callbacks) {
        const index = callbacks.indexOf(callback);
        if (index > -1) {
          callbacks.splice(index, 1);
        }
      }
    };
  }

  /**
   * Notify all subscribers of a state change
   */
  notify(key, newValue, oldValue) {
    const callbacks = this.listeners.get(key);

    if (callbacks) {
      callbacks.forEach(callback => {
        try {
          callback(newValue, oldValue);
        } catch (error) {
          console.error(`State listener error [${key}]:`, error);
        }
      });
    }
  }

  /**
   * Update state with partial object (merge)
   */
  update(key, partialValue) {
    const currentValue = this.get(key, {});

    if (typeof currentValue === 'object' && typeof partialValue === 'object') {
      this.set(key, { ...currentValue, ...partialValue });
    } else {
      console.warn(`Cannot merge non-object values for key: ${key}`);
      this.set(key, partialValue);
    }
  }

  /**
   * Get all state keys
   */
  keys() {
    return Array.from(this.state.keys());
  }

  /**
   * Get all state as object
   */
  toObject() {
    const obj = {};
    this.state.forEach((value, key) => {
      obj[key] = value;
    });
    return obj;
  }
}
