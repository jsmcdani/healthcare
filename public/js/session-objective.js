(function () {
  const STORAGE_KEY = 'orgagent:session-objective';
  const listeners = new Set();

  const defaultState = {
    capability: null,
    target: null,
    scope: {
      snapshotLabel: 'Active Snapshot',
      snapshotId: null,
      baselineLabel: null,
      baselineId: null,
      timeMode: 'Current',
      filters: [],
    },
    metadataOnly: true,
    updatedAt: new Date().toISOString(),
  };

  let state = loadState();

  function loadState() {
    try {
      const stored = window.localStorage?.getItem(STORAGE_KEY);
      if (stored) {
        const parsed = JSON.parse(stored);
        return {
          ...defaultState,
          ...parsed,
          scope: { ...defaultState.scope, ...(parsed.scope || {}) },
        };
      }
    } catch (error) {
      console.warn('SessionObjective: failed to load state', error);
    }
    return { ...defaultState };
  }

  function persist() {
    try {
      window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (error) {
      console.warn('SessionObjective: failed to persist state', error);
    }
  }

  function notify() {
    const snapshot = structuredClone
      ? structuredClone(state)
      : JSON.parse(JSON.stringify(state));
    listeners.forEach((listener) => {
      try {
        listener(snapshot);
      } catch (error) {
        console.error('SessionObjective listener failed', error);
      }
    });
  }

  function init(capabilityKey, metadata = {}) {
    state.capability = {
      key: capabilityKey,
      name: metadata.name || 'Capability',
      question:
        metadata.question ||
        'Which capability am I solving for?',
      description: metadata.description || '',
      icon: metadata.icon || 'bi-diagram-3',
    };
    state.metadataOnly =
      metadata.metadataOnly !== undefined ? metadata.metadataOnly : true;
    if (metadata.scope) {
      state.scope = { ...state.scope, ...metadata.scope };
    }
    state.updatedAt = new Date().toISOString();
    persist();
    notify();
  }

  function setTarget(target) {
    if (!target) {
      state.target = null;
    } else {
      state.target = {
        ...state.target,
        ...target,
        pinnedAt: new Date().toISOString(),
      };
    }
    state.updatedAt = new Date().toISOString();
    persist();
    notify();
  }

  function setScope(scope = {}) {
    state.scope = {
      ...state.scope,
      ...scope,
    };
    state.updatedAt = new Date().toISOString();
    persist();
    notify();
  }

  function subscribe(listener) {
    if (typeof listener !== 'function') {
      return () => {};
    }
    listeners.add(listener);
    listener(getState());
    return () => listeners.delete(listener);
  }

  function getState() {
    return structuredClone
      ? structuredClone(state)
      : JSON.parse(JSON.stringify(state));
  }

  window.SessionObjective = {
    init,
    subscribe,
    getState,
    setTarget,
    setScope,
    clearTarget: () => setTarget(null),
  };
})();
