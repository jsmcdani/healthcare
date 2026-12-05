(function () {
  const state = {
    orgId: null,
    targets: [],
    typeaheadVisible: false,
    currentContext: null,
    targetSearchAbort: null,
  };

  const elements = {};

  document.addEventListener('DOMContentLoaded', () => {
    cacheElements();
    initSessionObjective();
    wireOrgSelector();
    wireSearch();
    wireActions();
    loadOrgContext();
  });

  function cacheElements() {
    elements.targetInput = document.getElementById('targetSearchInput');
    elements.typeahead = document.getElementById('targetTypeahead');
    elements.targetPrompt = document.getElementById('targetPrompt');
    elements.resultsState = document.getElementById('resultsState');
    elements.loadingState = document.getElementById('loadingState');
    elements.errorState = document.getElementById('errorState');
    elements.errorMessage = document.getElementById('errorMessage');
    elements.summaryCards = {
      blastRadius: document.getElementById('blastRadiusScore'),
      totalImpacted: document.getElementById('totalImpactedCount'),
      highRisk: document.getElementById('highRiskCount'),
      recommendations: document.getElementById('recommendationsCount'),
    };
    elements.impactTableBody = document.getElementById('impactTableBody');
    elements.impactItemsSummary = document.getElementById('impactItemsSummary');
    elements.summaryKeyPoints = document.getElementById('summaryKeyPoints');
    elements.recommendationsList = document.getElementById('recommendationsList');
    elements.contextTargetLabel = document.getElementById('contextTargetLabel');
    elements.contextScopeLabel = document.getElementById('contextScopeLabel');
    elements.workflowSteps = document.querySelectorAll('.session-objective-step');
    elements.crumbTarget = document.getElementById('crumbTarget');
    elements.sessionBanner = document.getElementById('sessionBanner');
    elements.orgSelector = document.getElementById('orgSelector');
    elements.riskFragilityLink = document.getElementById('riskFragilityLink');
    elements.executionExplorerLink = document.getElementById('executionExplorerLink');
  }

  function initSessionObjective() {
    if (!window.SessionObjective) return;

    SessionObjective.init('change-impact', {
      name: 'Change Impact',
      question: 'If I change or remove this metadata, what else is affected?',
      icon: 'bi-diagram-3',
    });

    SessionObjective.subscribe(updateSessionUI);
  }

  function updateSessionUI(sessionState) {
    if (!sessionState) return;

    if (sessionState.target && elements.crumbTarget) {
      elements.crumbTarget.textContent = sessionState.target.displayLabel || sessionState.target.targetName;
    } else if (elements.crumbTarget) {
      elements.crumbTarget.textContent = 'Target';
    }

    const capabilityLinkSuffix = sessionState.target?.targetName
      ? `?target=${encodeURIComponent(sessionState.target.targetName)}`
      : '';

    if (elements.riskFragilityLink) {
      elements.riskFragilityLink.href = `/technical-debt-dashboard.html${capabilityLinkSuffix}`;
    }
    if (elements.executionExplorerLink) {
      elements.executionExplorerLink.href = `/execution-explorer.html${capabilityLinkSuffix}`;
    }

    renderWorkflowSteps(sessionState.target ? 'review-results' : 'select-target');
  }

  function wireOrgSelector() {
    if (!elements.orgSelector) return;
    elements.orgSelector.addEventListener('change', (event) => {
      state.orgId = event.target.value;
    });
  }

  async function loadOrgContext() {
    try {
      const response = await fetch('/api/org/context');
      const payload = await response.json();
      if (payload.success && payload.data?.orgId) {
        state.orgId = payload.data.orgId;
        if (elements.orgSelector) {
          elements.orgSelector.innerHTML = `<option value="${payload.data.orgId}" selected>${payload.data.orgName || payload.data.orgId}</option>`;
        }
      } else {
        showError('Unable to determine org context.');
      }
    } catch (error) {
      console.error('Failed to load org context', error);
      showError('Unable to load organization context.');
    }
  }

  function wireSearch() {
    if (!elements.targetInput) return;
    let debounceTimer;

    elements.targetInput.addEventListener('input', (event) => {
      const term = event.target.value.trim();
      hideTypeahead();

      if (term.length < 2) {
        return;
      }

      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => fetchTargets(term), 250);
    });

    document.addEventListener('click', (event) => {
      if (!event.target.closest('.target-search-container')) {
        hideTypeahead();
      }
    });
  }

  function renderWorkflowSteps(activeStep) {
    elements.workflowSteps.forEach((step) => {
      const stepId = step.getAttribute('data-step');
      step.classList.remove('completed', 'active');
      if (stepId === activeStep) {
        step.classList.add('active');
      } else if (
        (activeStep === 'review-results' && ['select-capability', 'select-target'].includes(stepId)) ||
        (activeStep === 'select-target' && stepId === 'select-capability')
      ) {
        step.classList.add('completed');
      }
    });
  }

  function showTypeahead(items = []) {
    if (!elements.typeahead) return;
    if (!items.length) {
      hideTypeahead();
      return;
    }

    elements.typeahead.innerHTML = items
      .map(
        (item) => `
        <div class="typeahead-item" data-id="${item.targetId}">
            <div>
                <div class="fw-semibold">${item.displayLabel || item.targetName}</div>
                <div class="meta">${item.targetType || 'metadata'} • ${item.objectName || 'Unknown object'}</div>
            </div>
            <span class="badge bg-light text-dark">${item.metadataType || 'metadata'}</span>
        </div>
    `
      )
      .join('');

    elements.typeahead.classList.remove('d-none');
    state.typeaheadVisible = true;

    elements.typeahead.querySelectorAll('.typeahead-item').forEach((node) => {
      node.addEventListener('click', () => {
        const target = state.targets.find((t) => t.targetId === node.dataset.id);
        if (target) {
          selectTarget(target);
        }
        hideTypeahead();
      });
    });
  }

  function hideTypeahead() {
    if (elements.typeahead) {
      elements.typeahead.classList.add('d-none');
      elements.typeahead.innerHTML = '';
    }
    state.typeaheadVisible = false;
  }

  async function fetchTargets(query) {
    if (!state.orgId) {
      showError('Please select an organization first.');
      return;
    }

    try {
      const params = new URLSearchParams({ query, orgId: state.orgId });
      const response = await fetch(`/api/capabilities/change-impact/targets?${params.toString()}`);
      const payload = await response.json();
      if (payload.success) {
        state.targets = payload.targets || [];
        showTypeahead(state.targets);
      } else {
        showError(payload.error || 'Failed to search metadata targets.');
      }
    } catch (error) {
      console.error('Target search failed', error);
      showError('Unable to search metadata targets.');
    }
  }

  function selectTarget(target) {
    if (window.SessionObjective) {
      SessionObjective.setTarget(target);
    }
    elements.targetInput.value = target.displayLabel || target.targetName;
    runImpactAnalysis(target);
  }

  async function runImpactAnalysis(target) {
    if (!state.orgId) {
      showError('Please select an organization first.');
      return;
    }

    showLoading();
    const sessionState = window.SessionObjective?.getState();
    const body = {
      orgId: state.orgId,
      targetId: target.targetId,
      targetType: target.targetType,
      targetName: target.targetName,
      displayLabel: target.displayLabel,
      objectName: target.objectName,
      target: target.targetName || target.displayLabel,
      scope: sessionState?.scope,
    };

    try {
      const response = await fetch('/api/capabilities/change-impact/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await response.json();
      if (payload.success) {
        state.currentContext = payload.context;
        renderResults(payload.context);
      } else {
        showError(payload.error || 'Impact analysis failed.');
      }
    } catch (error) {
      console.error('Impact analysis failed', error);
      showError('Impact analysis failed.');
    }
  }

  function renderResults(context) {
    hideLoading();
    if (!context) {
      showError('No analysis data received.');
      return;
    }

    elements.resultsState?.classList.remove('d-none');
    elements.errorState?.classList.add('d-none');

    elements.contextTargetLabel.textContent = context.target?.displayLabel || context.target?.targetName || '-';
    elements.contextScopeLabel.textContent = context.scope?.snapshotLabel || 'Active Snapshot';
    elements.summaryCards.blastRadius.textContent = context.blastRadius?.score !== undefined ? `${Math.round((context.blastRadius.score || 0) * 100)}%` : '—';
    elements.summaryCards.totalImpacted.textContent = context.summary?.stats?.totalImpacted ?? '—';
    elements.summaryCards.highRisk.textContent = context.summary?.stats?.highRiskCount ?? '0';
    elements.summaryCards.recommendations.textContent = context.summary?.recommendations?.length ?? '0';
    elements.impactItemsSummary.textContent = `${context.summary?.stats?.totalImpacted || 0} impacted items`;

    renderImpactTable(context.impact?.items || []);
    renderDetailPanel(context);
    renderWorkflowSteps('review-results');
  }

  function renderImpactTable(items) {
    if (!elements.impactTableBody) return;
    if (!items.length) {
      elements.impactTableBody.innerHTML = `
        <tr>
            <td colspan="5">
                <div class="impact-empty-state">
                    <i class="bi bi-inbox display-6 d-block mb-2"></i>
                    No impacted components were discovered for this target.
                </div>
            </td>
        </tr>`;
      return;
    }

    elements.impactTableBody.innerHTML = items
      .map(
        (item) => `
        <tr>
            <td>
                <span class="badge bg-light text-dark text-uppercase">${item.type || 'metadata'}</span>
            </td>
            <td>${item.name || 'Unknown'}</td>
            <td class="text-muted small">${item.impactDescription || 'Dependency detected'}</td>
            <td class="text-muted small">${item.recommendedAction || 'Review dependency'}</td>
            <td>
                <span class="risk-pill ${item.riskLevel || 'low'}">${(item.riskLevel || 'low').toUpperCase()}</span>
            </td>
        </tr>
    `
      )
      .join('');
  }

  function renderDetailPanel(context) {
    const keyPoints = context.summary?.keyPoints || [];
    const recommendations = context.summary?.recommendations || [];

    elements.summaryKeyPoints.innerHTML = keyPoints.length
      ? `<ul>${keyPoints.map((point) => `<li>${point}</li>`).join('')}</ul>`
      : '<p class="text-muted">No insights provided.</p>';

    elements.recommendationsList.innerHTML = recommendations.length
      ? recommendations.map((rec) => `<li>${rec}</li>`).join('')
      : '<li>No recommendations generated.</li>';
  }

  function showLoading() {
    elements.resultsState?.classList.add('d-none');
    elements.errorState?.classList.add('d-none');
    elements.loadingState?.classList.remove('d-none');
  }

  function hideLoading() {
    elements.loadingState?.classList.add('d-none');
  }

  function showError(message) {
    hideLoading();
    elements.resultsState?.classList.add('d-none');
    if (elements.errorState && elements.errorMessage) {
      elements.errorState.classList.remove('d-none');
      elements.errorMessage.textContent = message;
    }
  }

  function wireActions() {
    document.getElementById('exportReportBtn')?.addEventListener('click', exportReport);
    document.getElementById('shareContextBtn')?.addEventListener('click', shareContext);
    document.getElementById('btnExportSummary')?.addEventListener('click', exportReport);
    document.getElementById('btnShareImpact')?.addEventListener('click', shareContext);
    document.getElementById('explainImpactBtn')?.addEventListener('click', () => {
      document.getElementById('summaryKeyPoints')?.scrollIntoView({ behavior: 'smooth' });
    });
    document.getElementById('generateSummaryBtn')?.addEventListener('click', exportReport);
    document.getElementById('warmGraphBtn')?.addEventListener('click', () => alert('Graph exploration wiring TBD.'));
    document.getElementById('openGraphBtn')?.addEventListener('click', () => alert('Graph exploration wiring TBD.'));
  }

  function exportReport() {
    if (!state.currentContext) {
      alert('Run change impact analysis first.');
      return;
    }
    const blob = new Blob([JSON.stringify(state.currentContext, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `change-impact-${state.currentContext.target?.targetName || 'target'}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function shareContext() {
    if (!navigator.clipboard || !state.currentContext) {
      exportReport();
      return;
    }
    try {
      await navigator.clipboard.writeText(JSON.stringify(state.currentContext, null, 2));
      alert('Analysis copied to clipboard.');
    } catch (error) {
      console.warn('Clipboard permission denied, exporting instead.');
      exportReport();
    }
  }
})();
