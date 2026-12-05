# Session Edit Recovery Document
Generated: 2026-01-12T20:08:06.717804
Session File: C:\Users\jsmcd\.claude\projects\C--Users-jsmcd-MCP-Servient\92514790-7177-474a-aefb-3398f9cd3eeb.jsonl

## Summary
Total Edit operations on change-impact.js: 72

## All Edits (in order)


---
### Edit #1
**Line:** 31972
**Timestamp:** 2026-01-11T16:33:49.049Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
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
```

#### NEW STRING:
```javascript
  function wireActions() {
    document.getElementById('exportReportBtn')?.addEventListener('click', exportReport);
    document.getElementById('shareContextBtn')?.addEventListener('click', shareContext);
    document.getElementById('btnExportSummary')?.addEventListener('click', exportReport);
    document.getElementById('btnShareImpact')?.addEventListener('click', shareContext);
    document.getElementById('explainImpactBtn')?.addEventListener('click', () => {
      document.getElementById('summaryKeyPoints')?.scrollIntoView({ behavior: 'smooth' });
    });
    document.getElementById('generateSummaryBtn')?.addEventListener('click', exportReport);
    document.getElementById('warmGraphBtn')?.addEventListener('click', () => {
      document.getElementById('graphViewSection')?.scrollIntoView({ behavior: 'smooth' });
    });
    document.getElementById('openGraphBtn')?.addEventListener('click', openFullScreenGraph);
    document.getElementById('graphFitBtn')?.addEventListener('click', () => graphInstance?.fit());
    document.getElementById('graphFullscreenBtn')?.addEventListener('click', openFullScreenGraph);
  }

  // ============================================================
  // BI-DIRECTIONAL GRAPH VISUALIZATION
  // ============================================================

  let graphInstance = null;
  let lastGraphData = null;

  const graphTypeColors = {
    Object: '#4299e1',
    objects: '#4299e1',
    Field: '#4a90d9',
    fields: '#4a90d9',
    Flow: '#27ae60',
    flows: '#27ae60',
    ApexClass: '#8e44ad',
    apex_classes: '#8e44ad',
    ApexTrigger: '#e74c3c',
    apex_triggers: '#e74c3c',
    ValidationRule: '#e91e63',
    validation_rules: '#e91e63',
    Report: '#f39c12',
    reports: '#f39c12',
    Layout: '#1abc9c',
    layouts: '#1abc9c',
    FlexiPage: '#16a085',
    flexi_pages: '#16a085',
    Dashboard: '#9b59b6',
    dashboards: '#9b59b6',
    Unknown: '#718096'
  };

  /**
   * Fetch and render bi-directional graph for an object
   */
  async function fetchAndRenderObjectGraph(target) {
    if (!state.orgId || !target) return;

    // Determine if this is an object or field target
    const targetName = target.targetName || target.displayLabel || '';
    const isObject = !targetName.includes('.') && target.targetType !== 'Field';
    const objectName = isObject ? targetName : targetName.split('.')[0];

    if (!objectName) return;

    try {
      const depth = 2; // Keep it manageable for visualization
      const response = await fetch(`/api/graph/object-impact/${encodeURIComponent(objectName)}?orgId=${state.orgId}&depth=${depth}`);
      const data = await response.json();

      if (data.success) {
        const graphData = transformToGraphFormat(objectName, data);
        lastGraphData = graphData;
        renderImpactGraph(graphData);
        updateGraphStats(data.summary, depth);
      }
    } catch (error) {
      console.error('Failed to fetch object graph:', error);
    }
  }

  /**
   * Transform API response to Cytoscape-compatible format
   */
  function transformToGraphFormat(centerName, apiData) {
    const nodes = [];
    const edges = [];
    const nodeIds = new Set();

    // Add center node
    const centerId = `center_${centerName}`;
    nodes.push({
      data: {
        id: centerId,
        label: centerName,
        type: 'Object',
        isCenter: true
      }
    });
    nodeIds.add(centerId);

    // Process inbound (things that depend on this object)
    if (apiData.inbound) {
      Object.entries(apiData.inbound).forEach(([edgeType, items]) => {
        items.forEach((item, idx) => {
          const nodeId = `in_${item.type}_${item.name}_${idx}`;
          if (!nodeIds.has(nodeId)) {
            nodes.push({
              data: {
                id: nodeId,
                label: item.name,
                type: item.type,
                direction: 'inbound',
                depth: item.depth || 1
              }
            });
            nodeIds.add(nodeId);
          }
          edges.push({
            data: {
              id: `edge_${nodeId}_${centerId}`,
              source: nodeId,
              target: centerId,
              edgeType: edgeType
            }
          });
        });
      });
    }

    // Process outbound (things this object depends on)
    if (apiData.outbound) {
      Object.entries(apiData.outbound).forEach(([edgeType, items]) => {
        items.forEach((item, idx) => {
          const nodeId = `out_${item.type}_${item.name}_${idx}`;
          if (!nodeIds.has(nodeId)) {
            nodes.push({
              data: {
                id: nodeId,
                label: item.name,
                type: item.type,
                direction: 'outbound',
                depth: item.depth || 1
              }
            });
            nodeIds.add(nodeId);
          }
          edges.push({
            data: {
              id: `edge_${centerId}_${nodeId}`,
              source: centerId,
              target: nodeId,
 ...[TRUNCATED]
```


---
### Edit #2
**Line:** 31980
**Timestamp:** 2026-01-11T16:35:50.185Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    renderImpactTable(context.impact?.items || []);
    renderDetailPanel(context);
    renderWorkflowSteps('review-results');
  }
```

#### NEW STRING:
```javascript
    renderImpactTable(context.impact?.items || []);
    renderDetailPanel(context);
    renderWorkflowSteps('review-results');

    // Fetch and render bi-directional graph
    if (context.target) {
      fetchAndRenderObjectGraph(context.target);
    }
  }
```


---
### Edit #3
**Line:** 32006
**Timestamp:** 2026-01-11T16:47:10.798Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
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
```

#### NEW STRING:
```javascript
  async function loadOrgContext() {
    // Check URL params first
    const urlParams = new URLSearchParams(window.location.search);
    const urlOrgId = urlParams.get('orgId');

    if (urlOrgId) {
      state.orgId = urlOrgId;
      if (elements.orgSelector) {
        elements.orgSelector.innerHTML = `<option value="${urlOrgId}" selected>${urlOrgId}</option>`;
      }
      console.log('Using orgId from URL:', urlOrgId);
      return;
    }

    // Fall back to API
    try {
      const response = await fetch('/api/org/context');
      const payload = await response.json();
      if (payload.success && payload.data?.orgId) {
        state.orgId = payload.data.orgId;
        if (elements.orgSelector) {
          elements.orgSelector.innerHTML = `<option value="${payload.data.orgId}" selected>${payload.data.orgName || payload.data.orgId}</option>`;
        }
      } else {
        // Try to get from admin orgs API
        const orgsResponse = await fetch('/api/admin/orgs');
        const orgsPayload = await orgsResponse.json();
        if (orgsPayload.orgs?.length > 0) {
          state.orgId = orgsPayload.orgs[0].orgId;
          if (elements.orgSelector) {
            elements.orgSelector.innerHTML = orgsPayload.orgs.map(org =>
              `<option value="${org.orgId}">${org.name || org.orgId}</option>`
            ).join('');
          }
        } else {
          showError('No organizations available. Please configure an org first.');
        }
      }
    } catch (error) {
      console.error('Failed to load org context', error);
      showError('Unable to load organization context.');
    }
  }
```


---
### Edit #4
**Line:** 32159
**Timestamp:** 2026-01-11T17:48:39.818Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  function selectTarget(target) {
    if (window.SessionObjective) {
      SessionObjective.setTarget(target);
    }
    elements.targetInput.value = target.displayLabel || target.targetName;
    runImpactAnalysis(target);
  }
```

#### NEW STRING:
```javascript
  function selectTarget(target) {
    if (window.SessionObjective) {
      SessionObjective.setTarget(target);
    }
    elements.targetInput.value = target.displayLabel || target.targetName;

    // Immediately show results panel and fetch graph (don't wait for recipe)
    showResultsPanel(target);
    fetchAndRenderObjectGraph(target);

    // Run the full recipe analysis in background (may be slow due to LLM)
    runImpactAnalysis(target);
  }

  function showResultsPanel(target) {
    // Show results panel immediately with loading state
    elements.resultsState?.classList.remove('d-none');
    elements.targetPrompt?.classList.add('d-none');
    elements.errorState?.classList.add('d-none');

    // Update context strip
    if (elements.contextTargetLabel) {
      elements.contextTargetLabel.textContent = target.displayLabel || target.targetName || '-';
    }

    // Show loading indicators in summary cards
    elements.summaryCards.blastRadius.textContent = '...';
    elements.summaryCards.totalImpacted.textContent = '...';
    elements.summaryCards.highRisk.textContent = '...';
    elements.summaryCards.recommendations.textContent = '...';

    renderWorkflowSteps('review-results');
  }
```


---
### Edit #5
**Line:** 32163
**Timestamp:** 2026-01-11T17:49:13.538Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  async function runImpactAnalysis(target) {
    if (!state.orgId) {
      showError('Please select an organization first.');
      return;
    }

    showLoading();
```

#### NEW STRING:
```javascript
  async function runImpactAnalysis(target) {
    if (!state.orgId) {
      showError('Please select an organization first.');
      return;
    }

    // Don't show loading - graph is already rendering
```


---
### Edit #6
**Line:** 32183
**Timestamp:** 2026-01-11T17:56:46.327Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  /**
   * Fetch and render bi-directional graph for an object
   */
  async function fetchAndRenderObjectGraph(target) {
    if (!state.orgId || !target) return;

    // Determine if this is an object or field target
    const targetName = target.targetName || target.displayLabel || '';
    const isObject = !targetName.includes('.') && target.targetType !== 'Field';
    const objectName = isObject ? targetName : targetName.split('.')[0];

    if (!objectName) return;

    try {
      const depth = 2; // Keep it manageable for visualization
      const response = await fetch(`/api/graph/object-impact/${encodeURIComponent(objectName)}?orgId=${state.orgId}&depth=${depth}`);
      const data = await response.json();

      if (data.success) {
        const graphData = transformToGraphFormat(objectName, data);
        lastGraphData = graphData;
        renderImpactGraph(graphData);
        updateGraphStats(data.summary, depth);
      }
    } catch (error) {
      console.error('Failed to fetch object graph:', error);
    }
  }
```

#### NEW STRING:
```javascript
  /**
   * Fetch and render bi-directional graph for an object
   * Uses CACHED endpoint for fast lookup (no traversal)
   */
  async function fetchAndRenderObjectGraph(target) {
    if (!state.orgId || !target) return;

    // Determine if this is an object or field target
    const targetName = target.targetName || target.displayLabel || '';
    const isObject = !targetName.includes('.') && target.targetType !== 'Field';
    const isField = targetName.includes('.');

    try {
      let data;

      if (isField) {
        // Use cached field impact endpoint
        const response = await fetch(`/api/graph/field-impact-cached/${encodeURIComponent(targetName)}?orgId=${state.orgId}`);
        data = await response.json();
      } else {
        // Use cached object impact endpoint
        const objectName = isObject ? targetName : targetName.split('.')[0];
        const response = await fetch(`/api/graph/object-impact-cached/${encodeURIComponent(objectName)}?orgId=${state.orgId}`);
        data = await response.json();
      }

      if (data.success && data.cached) {
        // Transform cached data to graph format
        const graphData = transformCachedToGraphFormat(targetName, data);
        lastGraphData = graphData;
        renderImpactGraph(graphData);
        updateGraphStats({ totalInbound: data.inboundCount, totalOutbound: data.outboundCount || 0 }, 1);

        // Update summary cards with cached counts
        if (elements.summaryCards.totalImpacted) {
          elements.summaryCards.totalImpacted.textContent = data.inboundCount || 0;
        }
      } else if (data.error?.includes('Stats not computed')) {
        // Stats not computed yet - show message
        console.warn('Graph stats not computed. Run POST /api/graph/compute-stats first.');
        showGraphMessage('Run "Compute Stats" to enable fast graph lookups');
      }
    } catch (error) {
      console.error('Failed to fetch cached graph:', error);
    }
  }

  /**
   * Transform cached API response to Cytoscape-compatible format
   */
  function transformCachedToGraphFormat(centerName, apiData) {
    const nodes = [];
    const edges = [];
    const nodeIds = new Set();

    // Add center node
    const centerId = `center_${centerName}`;
    nodes.push({
      data: {
        id: centerId,
        label: centerName,
        type: apiData.name?.includes('.') ? 'Field' : 'Object',
        isCenter: true
      }
    });
    nodeIds.add(centerId);

    // Add top dependents from cached data
    if (apiData.topDependents?.length > 0) {
      apiData.topDependents.forEach((dep, idx) => {
        const nodeId = `dep_${dep.type}_${dep.name}_${idx}`;
        if (!nodeIds.has(nodeId)) {
          nodes.push({
            data: {
              id: nodeId,
              label: dep.name || 'Unknown',
              type: dep.type || 'Unknown',
              direction: 'inbound',
              depth: 1
            }
          });
          nodeIds.add(nodeId);
        }
        edges.push({
          data: {
            id: `edge_${nodeId}_${centerId}`,
            source: nodeId,
            target: centerId,
            edgeType: dep.edgeType || 'REFERENCES'
          }
        });
      });
    }

    return { nodes, edges };
  }

  function showGraphMessage(message) {
    const section = document.getElementById('graphViewSection');
    const container = document.getElementById('impactGraphContainer');
    if (section && container) {
      section.classList.remove('d-none');
      container.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#888;">${message}</div>`;
    }
  }
```


---
### Edit #7
**Line:** 32273
**Timestamp:** 2026-01-11T18:43:13.881Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  function selectTarget(target) {
    if (window.SessionObjective) {
      SessionObjective.setTarget(target);
    }
    elements.targetInput.value = target.displayLabel || target.targetName;

    // Immediately show results panel and fetch graph (don't wait for recipe)
    showResultsPanel(target);
    fetchAndRenderObjectGraph(target);

    // Run the full recipe analysis in background (may be slow due to LLM)
    runImpactAnalysis(target);
  }
```

#### NEW STRING:
```javascript
  function selectTarget(target) {
    if (window.SessionObjective) {
      SessionObjective.setTarget(target);
    }
    elements.targetInput.value = target.displayLabel || target.targetName;

    // Show results panel and fetch cached graph data (fast - no slow recipe)
    showResultsPanel(target);
    fetchAndRenderObjectGraph(target);

    // Skip the slow recipe - use cached data only
    // runImpactAnalysis(target);  // Disabled - too slow due to LLM step
  }
```


---
### Edit #8
**Line:** 32281
**Timestamp:** 2026-01-11T18:46:57.469Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
      if (data.success && data.cached) {
        // Transform cached data to graph format
        const graphData = transformCachedToGraphFormat(targetName, data);
        lastGraphData = graphData;
        renderImpactGraph(graphData);
        updateGraphStats({ totalInbound: data.inboundCount, totalOutbound: data.outboundCount || 0 }, 1);

        // Update summary cards with cached counts
        if (elements.summaryCards.totalImpacted) {
          elements.summaryCards.totalImpacted.textContent = data.inboundCount || 0;
        }
      } else if (data.error?.includes('Stats not computed')) {
```

#### NEW STRING:
```javascript
      if (data.success && data.cached) {
        // Transform cached data to graph format
        const graphData = transformCachedToGraphFormat(targetName, data);
        lastGraphData = graphData;
        renderImpactGraph(graphData);
        updateGraphStats({ totalInbound: data.inboundCount, totalOutbound: data.outboundCount || 0 }, 1);

        // Update ALL summary cards with cached counts
        if (elements.summaryCards.totalImpacted) {
          elements.summaryCards.totalImpacted.textContent = data.inboundCount || 0;
        }
        if (elements.summaryCards.blastRadius) {
          // Calculate blast radius as percentage (inbound / 100, capped at 100%)
          const blastScore = Math.min(100, Math.round((data.inboundCount || 0) / 10));
          elements.summaryCards.blastRadius.textContent = `${blastScore}%`;
        }
        if (elements.summaryCards.highRisk) {
          // Count high-risk dependents (Triggers, Apex)
          const highRisk = (data.topDependents || []).filter(d =>
            d.type === 'ApexTrigger' || d.type === 'ApexClass' || d.edgeType === 'TRIGGERS_ON'
          ).length;
          elements.summaryCards.highRisk.textContent = highRisk;
        }
        if (elements.summaryCards.recommendations) {
          elements.summaryCards.recommendations.textContent = data.topDependents?.length || 0;
        }

        // Update impact table with top dependents
        renderImpactTable(data.topDependents || []);

        // Mark workflow step complete
        renderWorkflowSteps('take-action');
      } else if (data.error?.includes('Stats not computed')) {
```


---
### Edit #9
**Line:** 32285
**Timestamp:** 2026-01-11T18:47:26.819Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  function showGraphMessage(message) {
    const section = document.getElementById('graphViewSection');
    const container = document.getElementById('impactGraphContainer');
    if (section && container) {
      section.classList.remove('d-none');
      container.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#888;">${message}</div>`;
    }
  }
```

#### NEW STRING:
```javascript
  function showGraphMessage(message) {
    const section = document.getElementById('graphViewSection');
    const container = document.getElementById('impactGraphContainer');
    if (section && container) {
      section.classList.remove('d-none');
      container.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#888;">${message}</div>`;
    }
  }

  /**
   * Render impact table from cached dependents data
   */
  function renderImpactTable(dependents) {
    const tbody = document.getElementById('impactTableBody');
    if (!tbody) return;

    if (!dependents || dependents.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No dependencies found</td></tr>`;
      return;
    }

    const riskLevel = (dep) => {
      if (dep.type === 'ApexTrigger' || dep.type === 'ApexClass') return 'high';
      if (dep.edgeType === 'TRIGGERS_ON') return 'high';
      if (dep.type === 'Flow') return 'medium';
      return 'low';
    };

    const riskBadge = (level) => {
      const colors = { high: 'danger', medium: 'warning', low: 'secondary' };
      return `<span class="badge bg-${colors[level] || 'secondary'}">${level}</span>`;
    };

    const typeIcon = (type) => {
      const icons = {
        Flow: 'bi-diagram-3',
        ApexTrigger: 'bi-lightning',
        ApexClass: 'bi-code-square',
        Layout: 'bi-layout-text-window',
        Report: 'bi-file-earmark-bar-graph',
        ValidationRule: 'bi-shield-check',
        FormulaField: 'bi-calculator'
      };
      return icons[type] || 'bi-file-earmark';
    };

    const rows = dependents.map(dep => {
      const risk = riskLevel(dep);
      const action = risk === 'high' ? 'Review before changes' :
                     risk === 'medium' ? 'Test after changes' : 'Monitor';
      return `
        <tr>
          <td><i class="bi ${typeIcon(dep.type)} me-1"></i>${dep.type || 'Unknown'}</td>
          <td><strong>${dep.name || 'Unknown'}</strong></td>
          <td>${dep.edgeType || 'REFERENCES'}</td>
          <td>${action}</td>
          <td>${riskBadge(risk)}</td>
        </tr>
      `;
    }).join('');

    tbody.innerHTML = rows;

    // Update summary text
    const summary = document.getElementById('impactItemsSummary');
    if (summary) {
      summary.textContent = `${dependents.length} items`;
    }
  }
```


---
### Edit #10
**Line:** 32332
**Timestamp:** 2026-01-11T18:55:34.049Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  function selectTarget(target) {
    if (window.SessionObjective) {
      SessionObjective.setTarget(target);
    }
    elements.targetInput.value = target.displayLabel || target.targetName;

    // Show results panel and fetch cached graph data (fast - no slow recipe)
    showResultsPanel(target);
    fetchAndRenderObjectGraph(target);

    // Skip the slow recipe - use cached data only
    // runImpactAnalysis(target);  // Disabled - too slow due to LLM step
  }
```

#### NEW STRING:
```javascript
  function selectTarget(target) {
    if (window.SessionObjective) {
      SessionObjective.setTarget(target);
    }
    elements.targetInput.value = target.displayLabel || target.targetName;

    // Show results panel immediately
    showResultsPanel(target);

    // Fetch graph data (uses cached endpoint directly for visualization)
    fetchAndRenderObjectGraph(target);

    // Run impact analysis through recipe (now uses cache-first pattern)
    runImpactAnalysis(target);
  }
```


---
### Edit #11
**Line:** 32336
**Timestamp:** 2026-01-11T19:12:25.404Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  async function runImpactAnalysis(target) {
    if (!state.orgId) {
      showError('Please select an organization first.');
      return;
    }

    showLoading();
```

#### NEW STRING:
```javascript
  async function runImpactAnalysis(target) {
    if (!state.orgId) {
      showError('Please select an organization first.');
      return;
    }

    // Don't show loading - results panel already visible with graph
```


---
### Edit #12
**Line:** 32392
**Timestamp:** 2026-01-11T19:37:03.838Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  function selectTarget(target) {
    if (window.SessionObjective) {
      SessionObjective.setTarget(target);
    }
    elements.targetInput.value = target.displayLabel || target.targetName;

    // Show results panel immediately
    showResultsPanel(target);

    // Fetch graph data (uses cached endpoint directly for visualization)
    fetchAndRenderObjectGraph(target);

    // Run impact analysis through recipe (now uses cache-first pattern)
    runImpactAnalysis(target);
  }
```

#### NEW STRING:
```javascript
  function selectTarget(target) {
    if (window.SessionObjective) {
      SessionObjective.setTarget(target);
    }
    elements.targetInput.value = target.displayLabel || target.targetName;

    // Get selected depth from UI
    const depthRadio = document.querySelector('input[name="depthOption"]:checked');
    const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
    state.selectedDepth = depth;

    // Show results panel immediately
    showResultsPanel(target);

    // Fetch graph data (uses cached endpoint for fast visualization)
    fetchAndRenderObjectGraph(target, depth);

    // Run full impact analysis with LLM recommendations (cached LLM responses)
    runImpactAnalysis(target, depth);
  }
```


---
### Edit #13
**Line:** 32395
**Timestamp:** 2026-01-11T19:41:40.446Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  function showResultsPanel(target) {
    // Show results panel immediately with loading state
    elements.resultsState?.classList.remove('d-none');
    elements.targetPrompt?.classList.add('d-none');
    elements.errorState?.classList.add('d-none');

    // Update context strip
    if (elements.contextTargetLabel) {
      elements.contextTargetLabel.textContent = target.displayLabel || target.targetName || '-';
    }

    // Show loading indicators in summary cards
    elements.summaryCards.blastRadius.textContent = '...';
    elements.summaryCards.totalImpacted.textContent = '...';
    elements.summaryCards.highRisk.textContent = '...';
    elements.summaryCards.recommendations.textContent = '...';

    renderWorkflowSteps('review-results');
  }
```

#### NEW STRING:
```javascript
  function showResultsPanel(target) {
    // Show results panel immediately with loading state
    elements.resultsState?.classList.remove('d-none');
    elements.targetPrompt?.classList.add('d-none');
    elements.errorState?.classList.add('d-none');

    // Update context strip
    if (elements.contextTargetLabel) {
      elements.contextTargetLabel.textContent = target.displayLabel || target.targetName || '-';
    }

    // Show loading indicators in summary cards
    elements.summaryCards.blastRadius.textContent = '...';
    elements.summaryCards.totalImpacted.textContent = '...';
    elements.summaryCards.highRisk.textContent = '...';
    elements.summaryCards.recommendations.textContent = '...';

    // Show loading state for recommendations
    const recList = document.getElementById('recommendationsList');
    if (recList) {
      recList.innerHTML = '<li class="text-muted"><i class="bi bi-hourglass-split me-2"></i>Generating AI recommendations...</li>';
    }

    const summaryPoints = document.getElementById('summaryKeyPoints');
    if (summaryPoints) {
      summaryPoints.innerHTML = '<div class="text-muted"><i class="bi bi-hourglass-split me-2"></i>Analyzing dependencies...</div>';
    }

    renderWorkflowSteps('review-results');
  }
```


---
### Edit #14
**Line:** 32398
**Timestamp:** 2026-01-11T19:45:25.241Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  async function runImpactAnalysis(target) {
    if (!state.orgId) {
      showError('Please select an organization first.');
      return;
    }

    // Don't show loading - results panel already visible with graph
    const sessionState = window.SessionObjective?.getState();
    const computedNodeKey = target.nodeKey || target.details?.id || target.targetId;
    const computedNodeId =
      target.nodeId ||
      target.details?._id ||
      (target.details?.collection && computedNodeKey
        ? `org_${state.orgId}_${target.details.collection}/${computedNodeKey}`
        : null);

    const body = {
      orgId: state.orgId,
      targetId: target.targetId,
      targetType: target.targetType,
      targetName: target.targetName,
      displayLabel: target.displayLabel,
      objectName: target.objectName,
      metadataType: target.metadataType,
      targetNodeId: computedNodeId,
      targetNodeKey: computedNodeKey,
      targetCollection: target.details?.collection || null,
      target: target.targetName || target.displayLabel,
      scope: sessionState?.scope,
    };
```

#### NEW STRING:
```javascript
  async function runImpactAnalysis(target, depth = 2) {
    if (!state.orgId) {
      showError('Please select an organization first.');
      return;
    }

    // Don't show loading - results panel already visible with graph
    const sessionState = window.SessionObjective?.getState();
    const computedNodeKey = target.nodeKey || target.details?.id || target.targetId;
    const computedNodeId =
      target.nodeId ||
      target.details?._id ||
      (target.details?.collection && computedNodeKey
        ? `org_${state.orgId}_${target.details.collection}/${computedNodeKey}`
        : null);

    const body = {
      orgId: state.orgId,
      targetId: target.targetId,
      targetType: target.targetType,
      targetName: target.targetName,
      displayLabel: target.displayLabel,
      objectName: target.objectName,
      metadataType: target.metadataType,
      targetNodeId: computedNodeId,
      targetNodeKey: computedNodeKey,
      targetCollection: target.details?.collection || null,
      target: target.targetName || target.displayLabel,
      scope: sessionState?.scope,
      maxDepth: depth,
    };
```


---
### Edit #15
**Line:** 32464
**Timestamp:** 2026-01-11T20:12:38.367Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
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

    // Fetch and render bi-directional graph
    if (context.target) {
      fetchAndRenderObjectGraph(context.target);
    }
  }
```

#### NEW STRING:
```javascript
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

    // Render grouped impact table with expand/collapse
    renderGroupedImpactTable(context.impact?.items || []);
    renderDetailPanel(context);
    renderWorkflowSteps('review-results');

    // Update graph with full traversal data
    if (context.raw?.result?.data) {
      const graphData = transformRecipeToGraphFormat(
        context.target?.targetName || context.target?.displayLabel,
        context.raw.result.data
      );
      if (graphData.nodes.length > 0) {
        lastGraphData = graphData;
        renderImpactGraph(graphData);
        updateGraphStats({
          totalInbound: context.raw.result.data.inboundDependents?.length || 0,
          totalOutbound: context.raw.result.data.outboundDependencies?.length || 0
        }, state.selectedDepth || 2);
      }
    }
  }

  /**
   * Transform recipe result data to graph format
   */
  function transformRecipeToGraphFormat(centerName, data) {
    const nodes = [];
    const edges = [];
    const nodeIds = new Set();

    // Add center node
    const centerId = `center_${centerName}`;
    nodes.push({
      data: {
        id: centerId,
        label: centerName,
        type: centerName?.includes('.') ? 'Field' : 'Object',
        isCenter: true
      }
    });
    nodeIds.add(centerId);

    // Add inbound dependents
    (data.inboundDependents || []).forEach((dep, idx) => {
      const nodeId = `in_${dep.type}_${dep.name}_${idx}`;
      if (!nodeIds.has(nodeId)) {
        nodes.push({
          data: {
            id: nodeId,
            label: dep.name || 'Unknown',
            type: dep.type || 'Unknown',
            direction: 'inbound',
            depth: dep.depth || 1
          }
        });
        nodeIds.add(nodeId);
      }
      edges.push({
        data: {
          id: `edge_${nodeId}_${centerId}`,
          source: nodeId,
          target: centerId,
          edgeType: dep.edgeType || 'REFERENCES'
        }
      });
    });

    // Add outbound dependencies
    (data.outboundDependencies || []).forEach((dep, idx) => {
      const nodeId = `out_${dep.type}_${dep.name}_${idx}`;
      if (!nodeIds.has(nodeId)) {
        nodes.push({
          data: {
            id: nodeId,
            label: dep.name || 'Unknown',
            type: dep.type || 'Unknown',
            direction: 'outbound',
            depth: dep.depth || 1
          }
        });
        nodeIds.add(nodeId);
      }
      edges.push({
        data: {
          id: `edge_${centerId}_${nodeId}`,
          source: centerId,
          target: nodeId,
          edgeType: dep.edgeType || 'REFERENCES'
        }
      });
    });

    return { nodes, edges };
  }

  /**
   * Render grouped impact table with expand/collapse by type
   */
  function renderGroupedImpactTable(items) {
    const tbody = document.getElementById('impactTableBody');
    if (!tbody) return;

    if (!items || items.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No dependencies found</td></tr>`;
      return;
    }

    // Group items by type
    const groups = {};
    items.forEach(item => {
      const type = item.type || 'Unknown';
      if (!groups[type]) {
        groups[type] = { inbound: [], outbound: [] };
      }
      if (item.direction === 'outbound') {
        groups[type].outbound.push(item);
      } else {
        groups[type].inbound.push(item);
      }
    });

    // Generate HTML for grouped results
    let html = '';
    const typeIcons = {
      Flow: 'bi-diagram-3',
      ApexTrigger: 'bi-lightning',
      ApexClass: 'bi-code-square',
      Layout: 'bi-layout-text-window',
      Report: 'bi-file-earmark-bar-graph',
      ValidationRule: 'bi-shield-check',
      Field: 'bi-input-cursor-text',
      Object: 'bi-table',
      FieldPermission: 'bi-key',
      fields: 'bi-input-cursor-text',
      objects: 'bi-table'
    };

    const riskBadge = (item) => {
      const level = item.riskLevel || 'low';
      const colors = { ...[TRUNCATED]
```


---
### Edit #16
**Line:** 32531
**Timestamp:** 2026-01-11T20:57:07.202Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  const state = {
    orgId: null,
    targets: [],
    typeaheadVisible: false,
    currentContext: null,
    targetSearchAbort: null,
  };
```

#### NEW STRING:
```javascript
  const state = {
    orgId: null,
    targets: [],
    typeaheadVisible: false,
    currentContext: null,
    targetSearchAbort: null,
    selectedTarget: null,
    selectedDepth: 2,
  };
```


---
### Edit #17
**Line:** 32534
**Timestamp:** 2026-01-11T20:57:26.251Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  function selectTarget(target) {
    if (window.SessionObjective) {
      SessionObjective.setTarget(target);
    }
    elements.targetInput.value = target.displayLabel || target.targetName;

    // Get selected depth from UI
    const depthRadio = document.querySelector('input[name="depthOption"]:checked');
    const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
    state.selectedDepth = depth;

    // Show results panel immediately
    showResultsPanel(target);

    // Fetch graph data (uses cached endpoint for fast visualization)
    fetchAndRenderObjectGraph(target, depth);

    // Run full impact analysis with LLM recommendations (cached LLM responses)
    runImpactAnalysis(target, depth);
  }
```

#### NEW STRING:
```javascript
  function selectTarget(target) {
    if (window.SessionObjective) {
      SessionObjective.setTarget(target);
    }
    elements.targetInput.value = target.displayLabel || target.targetName;

    // Store selected target
    state.selectedTarget = target;

    // Enable the Analyze button
    const analyzeBtn = document.getElementById('runAnalysisBtn');
    if (analyzeBtn) {
      analyzeBtn.disabled = false;
    }

    // Get selected depth from UI
    const depthRadio = document.querySelector('input[name="depthOption"]:checked');
    const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
    state.selectedDepth = depth;

    // Auto-run analysis when target is selected
    executeAnalysis();
  }

  function executeAnalysis() {
    if (!state.selectedTarget) {
      showError('Please select a target first.');
      return;
    }

    // Get selected depth from UI
    const depthRadio = document.querySelector('input[name="depthOption"]:checked');
    const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
    state.selectedDepth = depth;

    // Show results panel immediately
    showResultsPanel(state.selectedTarget);

    // Fetch graph data (uses cached endpoint for fast visualization)
    fetchAndRenderObjectGraph(state.selectedTarget, depth);

    // Run full impact analysis with LLM recommendations (cached LLM responses)
    runImpactAnalysis(state.selectedTarget, depth);
  }
```


---
### Edit #18
**Line:** 32606
**Timestamp:** 2026-01-11T21:05:37.430Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  function wireActions() {
    document.getElementById('exportReportBtn')?.addEventListener('click', exportReport);
    document.getElementById('shareContextBtn')?.addEventListener('click', shareContext);
    document.getElementById('btnExportSummary')?.addEventListener('click', exportReport);
    document.getElementById('btnShareImpact')?.addEventListener('click', shareContext);
    document.getElementById('explainImpactBtn')?.addEventListener('click', () => {
      document.getElementById('summaryKeyPoints')?.scrollIntoView({ behavior: 'smooth' });
    });
    document.getElementById('generateSummaryBtn')?.addEventListener('click', exportReport);
    document.getElementById('warmGraphBtn')?.addEventListener('click', () => {
      document.getElementById('graphViewSection')?.scrollIntoView({ behavior: 'smooth' });
    });
    document.getElementById('openGraphBtn')?.addEventListener('click', openFullScreenGraph);
    document.getElementById('graphFitBtn')?.addEventListener('click', () => graphInstance?.fit());
    document.getElementById('graphFullscreenBtn')?.addEventListener('click', openFullScreenGraph);
  }
```

#### NEW STRING:
```javascript
  function wireActions() {
    document.getElementById('exportReportBtn')?.addEventListener('click', exportReport);
    document.getElementById('shareContextBtn')?.addEventListener('click', shareContext);
    document.getElementById('btnExportSummary')?.addEventListener('click', exportReport);
    document.getElementById('btnShareImpact')?.addEventListener('click', shareContext);
    document.getElementById('explainImpactBtn')?.addEventListener('click', () => {
      document.getElementById('summaryKeyPoints')?.scrollIntoView({ behavior: 'smooth' });
    });
    document.getElementById('generateSummaryBtn')?.addEventListener('click', exportReport);
    document.getElementById('warmGraphBtn')?.addEventListener('click', () => {
      document.getElementById('graphViewSection')?.scrollIntoView({ behavior: 'smooth' });
    });
    document.getElementById('openGraphBtn')?.addEventListener('click', openFullScreenGraph);
    document.getElementById('graphFitBtn')?.addEventListener('click', () => graphInstance?.fit());
    document.getElementById('graphFullscreenBtn')?.addEventListener('click', openFullScreenGraph);

    // Wire up the Analyze button
    const analyzeBtn = document.getElementById('runAnalysisBtn');
    if (analyzeBtn) {
      analyzeBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOption"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
          state.selectedDepth = depth;
          showResultsPanel(state.selectedTarget);
          runImpactAnalysis(state.selectedTarget, depth);
        }
      });
    }
  }
```


---
### Edit #19
**Line:** 32610
**Timestamp:** 2026-01-11T21:05:48.498Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  function selectTarget(target) {
    if (window.SessionObjective) {
      SessionObjective.setTarget(target);
    }
    elements.targetInput.value = target.displayLabel || target.targetName;

    // Get selected depth from UI
    const depthRadio = document.querySelector('input[name="depthOption"]:checked');
    const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
    state.selectedDepth = depth;

    // Show results panel immediately
    showResultsPanel(target);

    // Fetch graph data (uses cached endpoint for fast visualization)
    fetchAndRenderObjectGraph(target, depth);

    // Run full impact analysis with LLM recommendations (cached LLM responses)
    runImpactAnalysis(target, depth);
  }
```

#### NEW STRING:
```javascript
  function selectTarget(target) {
    if (window.SessionObjective) {
      SessionObjective.setTarget(target);
    }
    elements.targetInput.value = target.displayLabel || target.targetName;

    // Store selected target
    state.selectedTarget = target;

    // Enable the Analyze button
    const analyzeBtn = document.getElementById('runAnalysisBtn');
    if (analyzeBtn) {
      analyzeBtn.disabled = false;
    }

    // Get selected depth from UI
    const depthRadio = document.querySelector('input[name="depthOption"]:checked');
    const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
    state.selectedDepth = depth;

    // Show results panel immediately
    showResultsPanel(target);

    // Fetch graph data (uses cached endpoint for fast visualization)
    fetchAndRenderObjectGraph(target, depth);

    // Run full impact analysis with LLM recommendations (cached LLM responses)
    runImpactAnalysis(target, depth);
  }
```


---
### Edit #20
**Line:** 33166
**Timestamp:** 2026-01-11T22:41:48.465Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Show results panel immediately
    showResultsPanel(target);

    // Fetch graph data (uses cached endpoint for fast visualization)
    fetchAndRenderObjectGraph(target, depth);

    // Run full impact analysis with LLM recommendations (cached LLM responses)
    runImpactAnalysis(target, depth);
  }
```

#### NEW STRING:
```javascript
    // Show results panel immediately
    showResultsPanel(target);

    // Fetch graph data (uses cached endpoint for fast visualization)
    // Full LLM analysis only runs when user clicks "Analyze" button
    fetchAndRenderObjectGraph(target, depth);
  }
```


---
### Edit #21
**Line:** 33170
**Timestamp:** 2026-01-11T22:43:48.731Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Show loading state for recommendations
    const recList = document.getElementById('recommendationsList');
    if (recList) {
      recList.innerHTML = '<li class="text-muted"><i class="bi bi-hourglass-split me-2"></i>Generating AI recommendations...</li>';
    }
```

#### NEW STRING:
```javascript
    // Show placeholder for recommendations - will populate when user clicks Analyze
    const recList = document.getElementById('recommendationsList');
    if (recList) {
      recList.innerHTML = '<li class="text-muted"><i class="bi bi-play-circle me-2"></i>Click <strong>Analyze</strong> to generate AI recommendations</li>';
    }
```


---
### Edit #22
**Line:** 33173
**Timestamp:** 2026-01-11T22:45:19.893Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    const summaryPoints = document.getElementById('summaryKeyPoints');
    if (summaryPoints) {
      summaryPoints.innerHTML = '<div class="text-muted"><i class="bi bi-hourglass-split me-2"></i>Analyzing dependencies...</div>';
```

#### NEW STRING:
```javascript
    const summaryPoints = document.getElementById('summaryKeyPoints');
    if (summaryPoints) {
      summaryPoints.innerHTML = '<div class="text-muted"><i class="bi bi-diagram-3 me-2"></i>Dependency graph loaded. Click <strong>Analyze</strong> for detailed insights.</div>';
```


---
### Edit #23
**Line:** 33240
**Timestamp:** 2026-01-11T23:00:39.845Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
        // Update impact table with top dependents
        renderImpactTable(data.topDependents || []);

        // Mark workflow step complete
        renderWorkflowSteps('take-action');
```

#### NEW STRING:
```javascript
        // Show placeholder - full dependency analysis requires clicking Analyze
        const tbody = document.getElementById('impactTableBody');
        if (tbody) {
          tbody.innerHTML = `
            <tr>
              <td colspan="5" class="text-center py-4">
                <div class="text-muted">
                  <i class="bi bi-diagram-3 display-6 d-block mb-2"></i>
                  <strong>${data.inboundCount || 0} inbound</strong> and <strong>${data.outboundCount || 0} outbound</strong> dependencies found.
                  <br><br>
                  <span class="text-primary">Click <strong>Analyze</strong> to see full bi-directional dependency analysis with recommendations.</span>
                </div>
              </td>
            </tr>`;
        }

        // Mark workflow step as ready for analysis
        renderWorkflowSteps('review-results');
```


---
### Edit #24
**Line:** 33260
**Timestamp:** 2026-01-11T23:05:55.711Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Wire up the Analyze button
    const analyzeBtn = document.getElementById('runAnalysisBtn');
    if (analyzeBtn) {
      analyzeBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOption"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
          state.selectedDepth = depth;
          showResultsPanel(state.selectedTarget);
          runImpactAnalysis(state.selectedTarget, depth);
        }
      });
    }
  }
```

#### NEW STRING:
```javascript
    // Wire up the Analyze button (in target panel)
    const analyzeBtn = document.getElementById('runAnalysisBtn');
    if (analyzeBtn) {
      analyzeBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOption"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
          state.selectedDepth = depth;
          showResultsPanel(state.selectedTarget);
          runImpactAnalysis(state.selectedTarget, depth);
        }
      });
    }

    // Wire up the Full Analysis button (in results panel)
    const fullAnalysisBtn = document.getElementById('runFullAnalysisBtn');
    if (fullAnalysisBtn) {
      fullAnalysisBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
          state.selectedDepth = depth;

          // Show loading state
          fullAnalysisBtn.disabled = true;
          fullAnalysisBtn.innerHTML = '<span class="spinner-border spinner-border-sm me-1"></span>Analyzing...';

          runImpactAnalysis(state.selectedTarget, depth).finally(() => {
            fullAnalysisBtn.disabled = false;
            fullAnalysisBtn.innerHTML = '<i class="bi bi-play-fill me-1"></i>Run Full Analysis';
          });
        }
      });
    }
  }
```


---
### Edit #25
**Line:** 33313
**Timestamp:** 2026-01-11T23:13:05.907Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Wire up the Analyze button
    const analyzeBtn = document.getElementById('runAnalysisBtn');
    if (analyzeBtn) {
      analyzeBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOption"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
          state.selectedDepth = depth;
          showResultsPanel(state.selectedTarget);
          runImpactAnalysis(state.selectedTarget, depth);
        }
      });
    }
  }
```

#### NEW STRING:
```javascript
    // Wire up the Analyze button (in target prompt panel)
    const analyzeBtn = document.getElementById('runAnalysisBtn');
    if (analyzeBtn) {
      analyzeBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOption"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
          state.selectedDepth = depth;
          // Sync depth to results panel
          syncDepthToResultsPanel(depth);
          showResultsPanel(state.selectedTarget);
          runImpactAnalysis(state.selectedTarget, depth);
        }
      });
    }

    // Wire up the Run Full Analysis button (in results panel)
    const fullAnalysisBtn = document.getElementById('runFullAnalysisBtn');
    if (fullAnalysisBtn) {
      fullAnalysisBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
          state.selectedDepth = depth;
          runImpactAnalysis(state.selectedTarget, depth);
        }
      });
    }

    // Wire up depth selector sync between panels
    document.querySelectorAll('input[name="depthOption"]').forEach(radio => {
      radio.addEventListener('change', (e) => {
        syncDepthToResultsPanel(parseInt(e.target.value, 10));
      });
    });
    document.querySelectorAll('input[name="depthOptionResults"]').forEach(radio => {
      radio.addEventListener('change', (e) => {
        syncDepthToTargetPanel(parseInt(e.target.value, 10));
      });
    });
  }

  /**
   * Sync depth from target panel to results panel
   */
  function syncDepthToResultsPanel(depth) {
    const radio = document.getElementById(`depthR${depth}`);
    if (radio) radio.checked = true;
  }

  /**
   * Sync depth from results panel to target panel
   */
  function syncDepthToTargetPanel(depth) {
    const radio = document.getElementById(`depth${depth}`);
    if (radio) radio.checked = true;
  }
```


---
### Edit #26
**Line:** 33550
**Timestamp:** 2026-01-12T14:03:40.873Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  const elements = {};

  document.addEventListener('DOMContentLoaded', () => {
```

#### NEW STRING:
```javascript
  const elements = {};

  /**
   * Map refType/edgeType to user-friendly labels
   * Schema contract: READ, WRITE, FILTER, ASSIGN, INVOKE, TRIGGERED_BY, CONSTRAINED_BY, USES
   */
  const REF_TYPE_LABELS = {
    // New canonical types
    'READ': 'Reads',
    'WRITE': 'Writes',
    'FILTER': 'Filters on',
    'ASSIGN': 'Assigns',
    'INVOKE': 'Invokes',
    'TRIGGERED_BY': 'Triggered by',
    'CONSTRAINED_BY': 'Constrained by',
    'USES': 'Uses',
    // Legacy edge types (backwards compatibility)
    'READS_FIELD': 'Reads',
    'WRITES_FIELD': 'Writes',
    'TRIGGERS_ON': 'Triggered by',
    'VALIDATES': 'Validates',
    'DISPLAYS': 'Displays',
    'REFERENCES': 'References',
    'FORMULA_DEPENDS': 'Formula uses',
    'LOOKUP': 'Lookup to',
    'MASTER_DETAIL': 'Master-Detail to',
    'BELONGS_TO': 'Belongs to'
  };

  /**
   * Get user-friendly label for edge type
   */
  function getRefTypeLabel(refType, edgeType) {
    const type = refType || edgeType || 'REFERENCES';
    return REF_TYPE_LABELS[type] || type;
  }

  /**
   * Get CSS class for ref type badge
   */
  function getRefTypeBadgeClass(refType, edgeType) {
    const type = refType || edgeType || '';
    if (type.includes('WRITE') || type === 'ASSIGN') return 'bg-warning text-dark';
    if (type.includes('TRIGGER') || type === 'CONSTRAINED_BY' || type === 'VALIDATES') return 'bg-danger';
    if (type.includes('READ') || type === 'DISPLAYS' || type === 'FILTER') return 'bg-info';
    if (type === 'INVOKE') return 'bg-purple';
    return 'bg-secondary';
  }

  document.addEventListener('DOMContentLoaded', () => {
```


---
### Edit #27
**Line:** 33558
**Timestamp:** 2026-01-12T14:04:08.865Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
            <td>${directionBadge(item.direction)} ${item.edgeType || ''}</td>
```

#### NEW STRING:
```javascript
            <td><span class="badge ${getRefTypeBadgeClass(item.refType, item.edgeType)}">${getRefTypeLabel(item.refType, item.edgeType)}</span></td>
```


---
### Edit #28
**Line:** 33561
**Timestamp:** 2026-01-12T14:04:21.199Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
          <td>${dep.edgeType || 'REFERENCES'}</td>
```

#### NEW STRING:
```javascript
          <td><span class="badge ${getRefTypeBadgeClass(dep.refType, dep.edgeType)}">${getRefTypeLabel(dep.refType, dep.edgeType)}</span></td>
```


---
### Edit #29
**Line:** 33592
**Timestamp:** 2026-01-12T14:06:19.939Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    const riskLevel = (dep) => {
      if (dep.type === 'ApexTrigger' || dep.type === 'ApexClass') return 'high';
      if (dep.edgeType === 'TRIGGERS_ON') return 'high';
      if (dep.type === 'Flow') return 'medium';
      return 'low';
    };
```

#### NEW STRING:
```javascript
    const riskLevel = (dep) => {
      const refType = dep.refType || dep.edgeType || '';
      if (dep.type === 'ApexTrigger' || dep.type === 'ApexClass') return 'high';
      if (refType === 'TRIGGERED_BY' || refType === 'TRIGGERS_ON' || refType === 'WRITE' || refType === 'WRITES_FIELD') return 'high';
      if (refType === 'CONSTRAINED_BY' || refType === 'VALIDATES') return 'medium';
      if (dep.type === 'Flow') return 'medium';
      return 'low';
    };
```


---
### Edit #30
**Line:** 33635
**Timestamp:** 2026-01-12T14:14:15.608Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Wire up the Analyze button
    const analyzeBtn = document.getElementById('runAnalysisBtn');
    if (analyzeBtn) {
      analyzeBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOption"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
          state.selectedDepth = depth;
          showResultsPanel(state.selectedTarget);
          runImpactAnalysis(state.selectedTarget, depth);
        }
      });
    }
  }
```

#### NEW STRING:
```javascript
    // Wire up the Analyze button (main search panel)
    const analyzeBtn = document.getElementById('runAnalysisBtn');
    if (analyzeBtn) {
      analyzeBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOption"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
          state.selectedDepth = depth;
          showResultsPanel(state.selectedTarget);
          runImpactAnalysis(state.selectedTarget, depth);
        } else {
          showError('Please select a target first by searching and clicking a result.');
        }
      });
    }

    // Wire up the Run Full Analysis button (results panel)
    const fullAnalysisBtn = document.getElementById('runFullAnalysisBtn');
    if (fullAnalysisBtn) {
      fullAnalysisBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          // Use the depth from results panel radio buttons
          const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : state.selectedDepth || 2;
          state.selectedDepth = depth;
          runImpactAnalysis(state.selectedTarget, depth);
        } else {
          showError('Please select a target first by searching and clicking a result.');
        }
      });
    }
  }
```


---
### Edit #31
**Line:** 33658
**Timestamp:** 2026-01-12T14:15:15.950Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Don't show loading - results panel already visible with graph
    const sessionState = window.SessionObjective?.getState();
    const computedNodeKey = target.nodeKey || target.details?.id || target.targetId;
    const computedNodeId =
      target.nodeId ||
      target.details?._id ||
      (target.details?.collection && computedNodeKey
        ? `org_${state.orgId}_${target.details.collection}/${computedNodeKey}`
        : null);

    const body = {
      orgId: state.orgId,
      targetId: target.targetId,
      targetType: target.targetType,
      targetName: target.targetName,
      displayLabel: target.displayLabel,
      objectName: target.objectName,
      metadataType: target.metadataType,
      targetNodeId: computedNodeId,
      targetNodeKey: computedNodeKey,
      targetCollection: target.details?.collection || null,
      target: target.targetName || target.displayLabel,
      scope: sessionState?.scope,
      maxDepth: depth,
    };
```

#### NEW STRING:
```javascript
    // Don't show loading - results panel already visible with graph
    const sessionState = window.SessionObjective?.getState();

    // Resolve collection from multiple sources
    const collection = target.collection || target.details?.collection || inferCollection(target.targetType);
    const computedNodeKey = target.nodeKey || target.details?.id || target.details?._key ||
      (target.targetName || '').replace(/[^a-zA-Z0-9_-]/g, '_') || target.targetId;
    const computedNodeId =
      target.nodeId ||
      target.details?._id ||
      (collection && computedNodeKey
        ? `org_${state.orgId}_${collection}/${computedNodeKey}`
        : null);

    console.log('[DEBUG] Analysis request:', { collection, computedNodeKey, computedNodeId, target });

    const body = {
      orgId: state.orgId,
      targetId: target.targetId,
      targetType: target.targetType,
      targetName: target.targetName,
      displayLabel: target.displayLabel,
      objectName: target.objectName,
      metadataType: target.metadataType,
      targetNodeId: computedNodeId,
      targetNodeKey: computedNodeKey,
      targetCollection: collection,
      target: target.targetName || target.displayLabel,
      scope: sessionState?.scope,
      maxDepth: depth,
    };
```


---
### Edit #32
**Line:** 33662
**Timestamp:** 2026-01-12T14:15:27.109Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  /**
   * Get CSS class for ref type badge
   */
  function getRefTypeBadgeClass(refType, edgeType) {
    const type = refType || edgeType || '';
    if (type.includes('WRITE') || type === 'ASSIGN') return 'bg-warning text-dark';
    if (type.includes('TRIGGER') || type === 'CONSTRAINED_BY' || type === 'VALIDATES') return 'bg-danger';
    if (type.includes('READ') || type === 'DISPLAYS' || type === 'FILTER') return 'bg-info';
    if (type === 'INVOKE') return 'bg-purple';
    return 'bg-secondary';
  }
```

#### NEW STRING:
```javascript
  /**
   * Get CSS class for ref type badge
   */
  function getRefTypeBadgeClass(refType, edgeType) {
    const type = refType || edgeType || '';
    if (type.includes('WRITE') || type === 'ASSIGN') return 'bg-warning text-dark';
    if (type.includes('TRIGGER') || type === 'CONSTRAINED_BY' || type === 'VALIDATES') return 'bg-danger';
    if (type.includes('READ') || type === 'DISPLAYS' || type === 'FILTER') return 'bg-info';
    if (type === 'INVOKE') return 'bg-purple';
    return 'bg-secondary';
  }

  /**
   * Infer collection name from target type
   */
  function inferCollection(targetType) {
    const collectionMap = {
      Object: 'objects',
      Field: 'fields',
      Flow: 'flows',
      ApexClass: 'apex_classes',
      ApexTrigger: 'apex_triggers',
      ValidationRule: 'validation_rules',
      Layout: 'layouts',
      FlexiPage: 'flexipages',
      Report: 'reports',
      Dashboard: 'dashboards',
      PermissionSet: 'permission_sets',
      Profile: 'profiles',
      metadata: 'objects',
      field: 'fields',
    };
    return collectionMap[targetType] || 'objects';
  }
```


---
### Edit #33
**Line:** 33675
**Timestamp:** 2026-01-12T14:21:20.263Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
        // Show placeholder - full dependency analysis requires clicking Analyze
        const tbody = document.getElementById('impactTableBody');
        if (tbody) {
          tbody.innerHTML = `
            <tr>
              <td colspan="5" class="text-center py-4">
                <div class="text-muted">
                  <i class="bi bi-diagram-3 display-6 d-block mb-2"></i>
                  <strong>${data.inboundCount || 0} inbound</strong> and <strong>${data.outboundCount || 0} outbound</strong> dependencies found.
                  <br><br>
                  <span class="text-primary">Click <strong>Analyze</strong> to see full bi-directional dependency analysis with recommendations.</span>
                </div>
              </td>
            </tr>`;
        }
```

#### NEW STRING:
```javascript
        // Show placeholder with actual clickable button
        const tbody = document.getElementById('impactTableBody');
        if (tbody) {
          tbody.innerHTML = `
            <tr>
              <td colspan="5" class="text-center py-4">
                <div class="text-muted">
                  <i class="bi bi-diagram-3 display-6 d-block mb-2"></i>
                  <strong>${data.inboundCount || 0} inbound</strong> and <strong>${data.outboundCount || 0} outbound</strong> dependencies found.
                  <br><br>
                  <button class="btn btn-primary mt-2" id="inlineAnalyzeBtn">
                    <i class="bi bi-play-fill me-1"></i>Run Full Analysis
                  </button>
                </div>
              </td>
            </tr>`;

          // Wire up the inline button
          document.getElementById('inlineAnalyzeBtn')?.addEventListener('click', () => {
            if (state.selectedTarget) {
              const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked') ||
                                 document.querySelector('input[name="depthOption"]:checked');
              const depth = depthRadio ? parseInt(depthRadio.value, 10) : state.selectedDepth || 2;
              runImpactAnalysis(state.selectedTarget, depth);
            }
          });
        }
```


---
### Edit #34
**Line:** 33683
**Timestamp:** 2026-01-12T14:21:58.621Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Wire up the Analyze button (main search panel)
    const analyzeBtn = document.getElementById('runAnalysisBtn');
    if (analyzeBtn) {
      analyzeBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOption"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
          state.selectedDepth = depth;
          showResultsPanel(state.selectedTarget);
          runImpactAnalysis(state.selectedTarget, depth);
        } else {
          showError('Please select a target first by searching and clicking a result.');
        }
      });
    }
```

#### NEW STRING:
```javascript
    // Wire up the Analyze button (main search panel)
    const analyzeBtn = document.getElementById('runAnalysisBtn');
    console.log('[DEBUG] Analyze button found:', !!analyzeBtn);
    if (analyzeBtn) {
      analyzeBtn.addEventListener('click', () => {
        console.log('[DEBUG] Analyze clicked, selectedTarget:', state.selectedTarget);
        alert('Analyze clicked! Target: ' + (state.selectedTarget?.targetName || 'NONE'));
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOption"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
          state.selectedDepth = depth;
          showResultsPanel(state.selectedTarget);
          runImpactAnalysis(state.selectedTarget, depth);
        } else {
          showError('Please select a target first by searching and clicking a result.');
        }
      });
    }
```


---
### Edit #35
**Line:** 33686
**Timestamp:** 2026-01-12T14:22:09.118Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Wire up the Run Full Analysis button (results panel)
    const fullAnalysisBtn = document.getElementById('runFullAnalysisBtn');
    if (fullAnalysisBtn) {
      fullAnalysisBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          // Use the depth from results panel radio buttons
          const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : state.selectedDepth || 2;
          state.selectedDepth = depth;
          runImpactAnalysis(state.selectedTarget, depth);
        } else {
          showError('Please select a target first by searching and clicking a result.');
        }
      });
    }
  }
```

#### NEW STRING:
```javascript
    // Wire up the Run Full Analysis button (results panel)
    const fullAnalysisBtn = document.getElementById('runFullAnalysisBtn');
    console.log('[DEBUG] Full Analysis button found:', !!fullAnalysisBtn);
    if (fullAnalysisBtn) {
      fullAnalysisBtn.addEventListener('click', () => {
        console.log('[DEBUG] Full Analysis clicked, selectedTarget:', state.selectedTarget);
        alert('Full Analysis clicked! Target: ' + (state.selectedTarget?.targetName || 'NONE'));
        if (state.selectedTarget) {
          // Use the depth from results panel radio buttons
          const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : state.selectedDepth || 2;
          state.selectedDepth = depth;
          runImpactAnalysis(state.selectedTarget, depth);
        } else {
          showError('Please select a target first by searching and clicking a result.');
        }
      });
    }
  }
```


---
### Edit #36
**Line:** 33689
**Timestamp:** 2026-01-12T14:22:17.293Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
          // Wire up the inline button
          document.getElementById('inlineAnalyzeBtn')?.addEventListener('click', () => {
            if (state.selectedTarget) {
              const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked') ||
                                 document.querySelector('input[name="depthOption"]:checked');
              const depth = depthRadio ? parseInt(depthRadio.value, 10) : state.selectedDepth || 2;
              runImpactAnalysis(state.selectedTarget, depth);
            }
          });
        }
```

#### NEW STRING:
```javascript
          // Wire up the inline button
          document.getElementById('inlineAnalyzeBtn')?.addEventListener('click', () => {
            console.log('[DEBUG] Inline button clicked, selectedTarget:', state.selectedTarget);
            alert('Inline Analysis clicked! Target: ' + (state.selectedTarget?.targetName || 'NONE'));
            if (state.selectedTarget) {
              const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked') ||
                                 document.querySelector('input[name="depthOption"]:checked');
              const depth = depthRadio ? parseInt(depthRadio.value, 10) : state.selectedDepth || 2;
              runImpactAnalysis(state.selectedTarget, depth);
            }
          });
        }
```


---
### Edit #37
**Line:** 33698
**Timestamp:** 2026-01-12T14:23:57.328Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    console.log('[DEBUG] Analysis request:', { collection, computedNodeKey, computedNodeId, target });

    const body = {
      orgId: state.orgId,
      targetId: target.targetId,
      targetType: target.targetType,
      targetName: target.targetName,
      displayLabel: target.displayLabel,
      objectName: target.objectName,
      metadataType: target.metadataType,
      targetNodeId: computedNodeId,
      targetNodeKey: computedNodeKey,
      targetCollection: collection,
      target: target.targetName || target.displayLabel,
      scope: sessionState?.scope,
      maxDepth: depth,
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
```

#### NEW STRING:
```javascript
    console.log('[DEBUG] Analysis request:', { collection, computedNodeKey, computedNodeId, target });

    const body = {
      orgId: state.orgId,
      targetId: target.targetId,
      targetType: target.targetType,
      targetName: target.targetName,
      displayLabel: target.displayLabel,
      objectName: target.objectName,
      metadataType: target.metadataType,
      targetNodeId: computedNodeId,
      targetNodeKey: computedNodeKey,
      targetCollection: collection,
      target: target.targetName || target.displayLabel,
      scope: sessionState?.scope,
      maxDepth: depth,
    };

    console.log('[DEBUG] Sending body:', JSON.stringify(body, null, 2));

    // Show loading indicator
    const tbody = document.getElementById('impactTableBody');
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4"><div class="spinner-border text-primary" role="status"></div><br>Running analysis...</td></tr>`;
    }

    try {
      const response = await fetch('/api/capabilities/change-impact/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      console.log('[DEBUG] Response status:', response.status);
      const payload = await response.json();
      console.log('[DEBUG] Response payload:', payload);

      if (payload.success) {
        state.currentContext = payload.context;
        renderResults(payload.context);
      } else {
        console.error('[DEBUG] API error:', payload.error);
        alert('API Error: ' + (payload.error || 'Unknown error'));
        showError(payload.error || 'Impact analysis failed.');
      }
    } catch (error) {
      console.error('[DEBUG] Fetch error:', error);
      alert('Fetch Error: ' + error.message);
      showError('Impact analysis failed: ' + error.message);
    }
  }
```


---
### Edit #38
**Line:** 33710
**Timestamp:** 2026-01-12T14:24:40.788Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  async function runImpactAnalysis(target, depth = 2) {
    if (!state.orgId) {
      showError('Please select an organization first.');
      return;
    }

    // Don't show loading - results panel already visible with graph
    const sessionState = window.SessionObjective?.getState();
```

#### NEW STRING:
```javascript
  async function runImpactAnalysis(target, depth = 2) {
    console.log('[DEBUG] runImpactAnalysis called with:', { target, depth, orgId: state.orgId });
    alert('runImpactAnalysis started! orgId=' + state.orgId);

    try {
      if (!state.orgId) {
        alert('ERROR: No orgId!');
        showError('Please select an organization first.');
        return;
      }

      // Don't show loading - results panel already visible with graph
      const sessionState = window.SessionObjective?.getState();
```


---
### Edit #39
**Line:** 33713
**Timestamp:** 2026-01-12T14:24:50.444Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    } catch (error) {
      console.error('[DEBUG] Fetch error:', error);
      alert('Fetch Error: ' + error.message);
      showError('Impact analysis failed: ' + error.message);
    }
  }
```

#### NEW STRING:
```javascript
    } catch (error) {
      console.error('[DEBUG] Fetch error:', error);
      alert('Fetch Error: ' + error.message);
      showError('Impact analysis failed: ' + error.message);
    }
    } catch (outerError) {
      console.error('[DEBUG] Outer error in runImpactAnalysis:', outerError);
      alert('runImpactAnalysis ERROR: ' + outerError.message);
    }
  }
```


---
### Edit #40
**Line:** 33720
**Timestamp:** 2026-01-12T14:25:19.192Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  async function runImpactAnalysis(target, depth = 2) {
    console.log('[DEBUG] runImpactAnalysis called with:', { target, depth, orgId: state.orgId });
    alert('runImpactAnalysis started! orgId=' + state.orgId);

    try {
      if (!state.orgId) {
        alert('ERROR: No orgId!');
        showError('Please select an organization first.');
        return;
      }

      // Don't show loading - results panel already visible with graph
      const sessionState = window.SessionObjective?.getState();

    // Resolve collection from multiple sources
    const collection = target.collection || target.details?.collection || inferCollection(target.targetType);
    const computedNodeKey = target.nodeKey || target.details?.id || target.details?._key ||
      (target.targetName || '').replace(/[^a-zA-Z0-9_-]/g, '_') || target.targetId;
    const computedNodeId =
      target.nodeId ||
      target.details?._id ||
      (collection && computedNodeKey
        ? `org_${state.orgId}_${collection}/${computedNodeKey}`
        : null);

    console.log('[DEBUG] Analysis request:', { collection, computedNodeKey, computedNodeId, target });

    const body = {
      orgId: state.orgId,
      targetId: target.targetId,
      targetType: target.targetType,
      targetName: target.targetName,
      displayLabel: target.displayLabel,
      objectName: target.objectName,
      metadataType: target.metadataType,
      targetNodeId: computedNodeId,
      targetNodeKey: computedNodeKey,
      targetCollection: collection,
      target: target.targetName || target.displayLabel,
      scope: sessionState?.scope,
      maxDepth: depth,
    };

    console.log('[DEBUG] Sending body:', JSON.stringify(body, null, 2));

    // Show loading indicator
    const tbody = document.getElementById('impactTableBody');
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4"><div class="spinner-border text-primary" role="status"></div><br>Running analysis...</td></tr>`;
    ...[TRUNCATED]
```

#### NEW STRING:
```javascript
  async function runImpactAnalysis(target, depth = 2) {
    try {
      console.log('[DEBUG] runImpactAnalysis called with:', { target, depth, orgId: state.orgId });
      alert('runImpactAnalysis started! orgId=' + state.orgId);

      if (!state.orgId) {
        alert('ERROR: No orgId!');
        showError('Please select an organization first.');
        return;
      }

      const sessionState = window.SessionObjective?.getState();

      // Resolve collection from multiple sources
      const collection = target.collection || target.details?.collection || inferCollection(target.targetType);
      const computedNodeKey = target.nodeKey || target.details?.id || target.details?._key ||
        (target.targetName || '').replace(/[^a-zA-Z0-9_-]/g, '_') || target.targetId;
      const computedNodeId =
        target.nodeId ||
        target.details?._id ||
        (collection && computedNodeKey
          ? `org_${state.orgId}_${collection}/${computedNodeKey}`
          : null);

      console.log('[DEBUG] Analysis request:', { collection, computedNodeKey, computedNodeId, target });
      alert('Computed nodeId: ' + computedNodeId);

      const body = {
        orgId: state.orgId,
        targetId: target.targetId,
        targetType: target.targetType,
        targetName: target.targetName,
        displayLabel: target.displayLabel,
        objectName: target.objectName,
        metadataType: target.metadataType,
        targetNodeId: computedNodeId,
        targetNodeKey: computedNodeKey,
        targetCollection: collection,
        target: target.targetName || target.displayLabel,
        scope: sessionState?.scope,
        maxDepth: depth,
      };

      console.log('[DEBUG] Sending body:', JSON.stringify(body, null, 2));

      // Show loading indicator
      const tbody = document.getElementById('impactTableBody');
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4"><div class="spinner-border text-primary" role="status"></div><br>Running analysis...</td></tr>`;
      }

      alert('About to fetch...');
      const response = await fetch('/api/capabilities/change-impact/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      console.log('[DEBUG] Response status:', response.status);
      alert('Response status: ' + response.status);

      const payload = await response.json();
      console.log('[DEBUG] Response payload:', payload);

      if (payload.success) {
        state.currentContext = payload.context;
        renderResults(payload.context);
      } else {
        console.error('[DEBUG] API error:', payload.error);
        alert('API Error: ' + (payload.error || 'Unknown error'));
        showError(payload.error || 'Impact analysis failed.');
      }
    } catch (error) {
      console.error('[DEBUG] runImpactAnalysis error:', error);
      alert('runImpactAnalysis ERROR: ' + error.message);
      showError('Impact analysis failed: ' + error.message);
    }
  }
```


---
### Edit #41
**Line:** 33732
**Timestamp:** 2026-01-12T14:27:49.202Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  async function runImpactAnalysis(target, depth = 2) {
    try {
      console.log('[DEBUG] runImpactAnalysis called with:', { target, depth, orgId: state.orgId });
      alert('runImpactAnalysis started! orgId=' + state.orgId);
```

#### NEW STRING:
```javascript
  async function runImpactAnalysis(target, depth = 2) {
    alert('ENTERED runImpactAnalysis function');
    try {
      console.log('[DEBUG] runImpactAnalysis called with:', { target, depth, orgId: state.orgId });
      alert('runImpactAnalysis started! orgId=' + state.orgId);
```


---
### Edit #42
**Line:** 33736
**Timestamp:** 2026-01-12T14:28:02.779Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
          // Wire up the inline button
          document.getElementById('inlineAnalyzeBtn')?.addEventListener('click', () => {
            console.log('[DEBUG] Inline button clicked, selectedTarget:', state.selectedTarget);
            alert('Inline Analysis clicked! Target: ' + (state.selectedTarget?.targetName || 'NONE'));
            if (state.selectedTarget) {
              const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked') ||
                                 document.querySelector('input[name="depthOption"]:checked');
              const depth = depthRadio ? parseInt(depthRadio.value, 10) : state.selectedDepth || 2;
              runImpactAnalysis(state.selectedTarget, depth);
            }
          });
```

#### NEW STRING:
```javascript
          // Wire up the inline button
          document.getElementById('inlineAnalyzeBtn')?.addEventListener('click', () => {
            console.log('[DEBUG] Inline button clicked, selectedTarget:', state.selectedTarget);
            alert('Inline Analysis clicked! Target: ' + (state.selectedTarget?.targetName || 'NONE'));
            if (state.selectedTarget) {
              const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked') ||
                                 document.querySelector('input[name="depthOption"]:checked');
              const depth = depthRadio ? parseInt(depthRadio.value, 10) : state.selectedDepth || 2;
              alert('About to call runImpactAnalysis with depth=' + depth);
              runImpactAnalysis(state.selectedTarget, depth);
              alert('Called runImpactAnalysis (async)');
            } else {
              alert('No selectedTarget!');
            }
          });
```


---
### Edit #43
**Line:** 33775
**Timestamp:** 2026-01-12T14:37:35.884Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  async function runImpactAnalysis(target, depth = 2) {
    alert('ENTERED runImpactAnalysis function');
    try {
      console.log('[DEBUG] runImpactAnalysis called with:', { target, depth, orgId: state.orgId });
      alert('runImpactAnalysis started! orgId=' + state.orgId);

      if (!state.orgId) {
        alert('ERROR: No orgId!');
        showError('Please select an organization first.');
        return;
      }

      const sessionState = window.SessionObjective?.getState();

      // Resolve collection from multiple sources
      const collection = target.collection || target.details?.collection || inferCollection(target.targetType);
      const computedNodeKey = target.nodeKey || target.details?.id || target.details?._key ||
        (target.targetName || '').replace(/[^a-zA-Z0-9_-]/g, '_') || target.targetId;
      const computedNodeId =
        target.nodeId ||
        target.details?._id ||
        (collection && computedNodeKey
          ? `org_${state.orgId}_${collection}/${computedNodeKey}`
          : null);

      console.log('[DEBUG] Analysis request:', { collection, computedNodeKey, computedNodeId, target });
      alert('Computed nodeId: ' + computedNodeId);

      const body = {
        orgId: state.orgId,
        targetId: target.targetId,
        targetType: target.targetType,
        targetName: target.targetName,
        displayLabel: target.displayLabel,
        objectName: target.objectName,
        metadataType: target.metadataType,
        targetNodeId: computedNodeId,
        targetNodeKey: computedNodeKey,
        targetCollection: collection,
        target: target.targetName || target.displayLabel,
        scope: sessionState?.scope,
        maxDepth: depth,
      };

      console.log('[DEBUG] Sending body:', JSON.stringify(body, null, 2));

      // Show loading indicator
      const tbody = document.getElementById('impactTableBody');
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4"><div c...[TRUNCATED]
```

#### NEW STRING:
```javascript
  async function runImpactAnalysis(target, depth = 2) {
    if (!state.orgId) {
      showError('Please select an organization first.');
      return;
    }

    // Show loading
    const tbody = document.getElementById('impactTableBody');
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4"><div class="spinner-border text-primary" role="status"></div><br>Running analysis...</td></tr>`;
    }

    // Build nodeId: for Object "Lead" -> org_{orgId}_objects/Lead, for Field "Lead.Status" -> org_{orgId}_fields/Lead_Status
    const targetName = target.targetName || target.displayLabel || '';
    const isField = targetName.includes('.');
    const collection = isField ? 'fields' : 'objects';
    const nodeKey = isField ? targetName.replace('.', '_') : targetName;
    const targetNodeId = `org_${state.orgId}_${collection}/${nodeKey}`;

    const body = {
      orgId: state.orgId,
      targetName: targetName,
      targetType: isField ? 'Field' : 'Object',
      targetNodeId: targetNodeId,
      targetNodeKey: nodeKey,
      targetCollection: collection,
      target: targetName,
      maxDepth: depth,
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
      console.error('Impact analysis failed:', error);
      showError('Impact analysis failed: ' + error.message);
    }
  }
```


---
### Edit #44
**Line:** 33779
**Timestamp:** 2026-01-12T14:37:53.701Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Wire up the Analyze button (main search panel)
    const analyzeBtn = document.getElementById('runAnalysisBtn');
    console.log('[DEBUG] Analyze button found:', !!analyzeBtn);
    if (analyzeBtn) {
      analyzeBtn.addEventListener('click', () => {
        console.log('[DEBUG] Analyze clicked, selectedTarget:', state.selectedTarget);
        alert('Analyze clicked! Target: ' + (state.selectedTarget?.targetName || 'NONE'));
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOption"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
          state.selectedDepth = depth;
          showResultsPanel(state.selectedTarget);
          runImpactAnalysis(state.selectedTarget, depth);
        } else {
          showError('Please select a target first by searching and clicking a result.');
        }
      });
    }

    // Wire up the Run Full Analysis button (results panel)
    const fullAnalysisBtn = document.getElementById('runFullAnalysisBtn');
    console.log('[DEBUG] Full Analysis button found:', !!fullAnalysisBtn);
    if (fullAnalysisBtn) {
      fullAnalysisBtn.addEventListener('click', () => {
        console.log('[DEBUG] Full Analysis clicked, selectedTarget:', state.selectedTarget);
        alert('Full Analysis clicked! Target: ' + (state.selectedTarget?.targetName || 'NONE'));
        if (state.selectedTarget) {
          // Use the depth from results panel radio buttons
          const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : state.selectedDepth || 2;
          state.selectedDepth = depth;
          runImpactAnalysis(state.selectedTarget, depth);
        } else {
          showError('Please select a target first by searching and clicking a result.');
        }
      });
    }
  }
```

#### NEW STRING:
```javascript
    // Wire up the Analyze button (main search panel)
    const analyzeBtn = document.getElementById('runAnalysisBtn');
    if (analyzeBtn) {
      analyzeBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOption"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
          state.selectedDepth = depth;
          showResultsPanel(state.selectedTarget);
          runImpactAnalysis(state.selectedTarget, depth);
        } else {
          showError('Please select a target first.');
        }
      });
    }

    // Wire up the Run Full Analysis button (results panel)
    const fullAnalysisBtn = document.getElementById('runFullAnalysisBtn');
    if (fullAnalysisBtn) {
      fullAnalysisBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : state.selectedDepth || 2;
          state.selectedDepth = depth;
          runImpactAnalysis(state.selectedTarget, depth);
        } else {
          showError('Please select a target first.');
        }
      });
    }
  }
```


---
### Edit #45
**Line:** 33782
**Timestamp:** 2026-01-12T14:38:05.747Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
          // Wire up the inline button
          document.getElementById('inlineAnalyzeBtn')?.addEventListener('click', () => {
            console.log('[DEBUG] Inline button clicked, selectedTarget:', state.selectedTarget);
            alert('Inline Analysis clicked! Target: ' + (state.selectedTarget?.targetName || 'NONE'));
            if (state.selectedTarget) {
              const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked') ||
                                 document.querySelector('input[name="depthOption"]:checked');
              const depth = depthRadio ? parseInt(depthRadio.value, 10) : state.selectedDepth || 2;
              alert('About to call runImpactAnalysis with depth=' + depth);
              runImpactAnalysis(state.selectedTarget, depth);
              alert('Called runImpactAnalysis (async)');
            } else {
              alert('No selectedTarget!');
            }
          });
```

#### NEW STRING:
```javascript
          // Wire up the inline button
          document.getElementById('inlineAnalyzeBtn')?.addEventListener('click', () => {
            if (state.selectedTarget) {
              const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked') ||
                                 document.querySelector('input[name="depthOption"]:checked');
              const depth = depthRadio ? parseInt(depthRadio.value, 10) : state.selectedDepth || 2;
              runImpactAnalysis(state.selectedTarget, depth);
            }
          });
```


---
### Edit #46
**Line:** 34357
**Timestamp:** 2026-01-12T20:27:46.374Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  /**
   * Render grouped impact table with expand/collapse by type
   */
  function renderGroupedImpactTable(items) {
    const tbody = document.getElementById('impactTableBody');
    if (!tbody) return;

    if (!items || items.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No dependencies found</td></tr>`;
      return;
    }

    // Group items by type
    const groups = {};
    items.forEach(item => {
      const type = item.type || 'Unknown';
      if (!groups[type]) {
        groups[type] = { inbound: [], outbound: [] };
      }
      if (item.direction === 'outbound') {
        groups[type].outbound.push(item);
      } else {
        groups[type].inbound.push(item);
      }
    });

    // Generate HTML for grouped results
    let html = '';
    const typeIcons = {
      Flow: 'bi-diagram-3',
      ApexTrigger: 'bi-lightning',
      ApexClass: 'bi-code-square',
      Layout: 'bi-layout-text-window',
      Report: 'bi-file-earmark-bar-graph',
      ValidationRule: 'bi-shield-check',
      Field: 'bi-input-cursor-text',
      Object: 'bi-table',
      FieldPermission: 'bi-key',
      fields: 'bi-input-cursor-text',
      objects: 'bi-table'
    };

    const riskBadge = (item) => {
      const level = item.riskLevel || 'low';
      const colors = { high: 'danger', critical: 'danger', medium: 'warning', low: 'secondary' };
      return `<span class="badge bg-${colors[level] || 'secondary'}">${level}</span>`;
    };

    const directionBadge = (direction) => {
      if (direction === 'inbound') {
        return '<span class="badge bg-info"><i class="bi bi-arrow-left me-1"></i>Inbound</span>';
      } else if (direction === 'outbound') {
        return '<span class="badge bg-success"><i class="bi bi-arrow-right me-1"></i>Outbound</span>';
      }
      return '';
    };

    Object.entries(groups).forEach(([type, typeGroup]) => {
      const totalCount = typeGroup.inbound.length + typeGroup.outbound.length;
      ...[TRUNCATED]
```

#### NEW STRING:
```javascript
  /**
   * Render tree view with clusters - COLLAPSED by default
   * Uses new cluster data with risk levels and refType breakdown
   */
  function renderGroupedImpactTable(items, clusters) {
    const tbody = document.getElementById('impactTableBody');
    if (!tbody) return;

    // If we have cluster data, use the new tree view
    if (clusters && (clusters.inbound?.length || clusters.outbound?.length)) {
      renderClusterTreeView(tbody, clusters);
      return;
    }

    // Fallback to legacy grouping if no cluster data
    if (!items || items.length === 0) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No dependencies found</td></tr>`;
      return;
    }

    // Group items by type (legacy)
    const groups = {};
    items.forEach(item => {
      const type = item.type || 'Unknown';
      if (!groups[type]) {
        groups[type] = { inbound: [], outbound: [] };
      }
      if (item.direction === 'outbound') {
        groups[type].outbound.push(item);
      } else {
        groups[type].inbound.push(item);
      }
    });

    renderLegacyGroupedTable(tbody, groups, items.length);
  }

  /**
   * Render cluster-based tree view (new format)
   */
  function renderClusterTreeView(tbody, clusters) {
    const typeIcons = {
      Flow: 'bi-diagram-3',
      ApexTrigger: 'bi-lightning',
      ApexClass: 'bi-code-square',
      Layout: 'bi-layout-text-window',
      Report: 'bi-file-earmark-bar-graph',
      ValidationRule: 'bi-shield-check',
      Field: 'bi-input-cursor-text',
      Object: 'bi-table',
      Profile: 'bi-person-badge',
      PermissionSet: 'bi-key',
      Dashboard: 'bi-speedometer2',
      FlexiPage: 'bi-window'
    };

    const riskColors = { high: 'danger', critical: 'danger', medium: 'warning', low: 'secondary' };

    const formatRefTypes = (byRefType) => {
      if (!byRefType) return '';
      return Object.entries(byRefType)
        .map(([rt, count]) => `<span class="badge bg-light text-dark me-1">${rt}: ${count}</span>`)
        .join('');
    };

    let html = '';
    let totalItems = 0;

    // Render inbound clusters
    if (clusters.inbound?.length) {
      html += `<tr class="table-primary"><td colspan="5"><strong><i class="bi bi-arrow-down-left me-2"></i>INBOUND</strong> (what depends on this target)</td></tr>`;

      // Sort by risk (high first) then by count
      const sortedInbound = [...clusters.inbound].sort((a, b) => {
        const riskOrder = { high: 0, medium: 1, low: 2 };
        if (riskOrder[a.risk] !== riskOrder[b.risk]) return riskOrder[a.risk] - riskOrder[b.risk];
        return b.count - a.count;
      });

      sortedInbound.forEach(cluster => {
        const icon = typeIcons[cluster.type] || 'bi-file-earmark';
        const groupId = `cluster_${cluster.direction}_${cluster.type}`.replace(/[^a-z0-9_]/gi, '_');
        totalItems += cluster.count;

        // Cluster header - COLLAPSED by default (chevron-right)
        html += `
          <tr class="group-header" data-group="${groupId}" style="cursor: pointer;">
            <td colspan="5">
              <div class="d-flex align-items-center justify-content-between">
                <div class="d-flex align-items-center gap-2">
                  <i class="bi bi-chevron-right group-toggle" data-group="${groupId}"></i>
                  <i class="bi ${icon} text-primary"></i>
                  <strong>${cluster.type}</strong>
                  <span class="badge bg-primary">${cluster.count}</span>
                  <span class="badge bg-${riskColors[cluster.risk] || 'secondary'}">${cluster.risk?.toUpperCase()}</span>
                </div>
                <div class="d-flex gap-1 flex-wrap">
                  ${formatRefTypes(cluster.byRefType)}
                </div>
              </div>
            </td>
          </tr>
        `;

        // Individual items (hidden by default)
        if (cluster.topItems?.length) {
          cluster.topItems.forEach((item, idx) => {
            html += `
              <tr class="group-item" data-group="${groupId}" style="display: none;">
                <td class="ps-4"><i class="bi ${icon} me-1 text-muted"></i>${cluster.type}</td>
                <td><strong>${item.name || 'Unknown'}</strong></td>
                <td><span class="badge ${getRefTypeBadgeClass(item.refType, null)}">${item.refType || 'USES'}</span></td>
                <td class="text-muted small">Review for impact</td>
                <td><span class="badge bg-${riskColors[cluster.risk] || 'secondary'}">${cluster.risk}</span></td>
              </tr>
            `;
          });
          // Show "more" indicator if there are more items
          if (cluster.count > cluster.topItems.length) {
            html += `
              <tr class="group-item" data-group="${groupId}" style="display: none;">
                <td colspan="5" class="ps-4 text-muted fst-italic">
                  <i class="bi bi-three-dots me-1"></i>+ ${cluster.count - cluster.topItems.leng...[TRUNCATED]
```


---
### Edit #47
**Line:** 34364
**Timestamp:** 2026-01-12T20:28:19.799Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Render grouped impact table with expand/collapse
    renderGroupedImpactTable(context.impact?.items || []);
    renderDetailPanel(context);
    renderWorkflowSteps('review-results');

    // Update graph with full traversal data
    if (context.raw?.result?.data) {
      const graphData = transformRecipeToGraphFormat(
        context.target?.targetName || context.target?.displayLabel,
        context.raw.result.data
      );
      if (graphData.nodes.length > 0) {
        lastGraphData = graphData;
        renderImpactGraph(graphData);
        updateGraphStats({
          totalInbound: context.raw.result.data.inboundDependents?.length || 0,
          totalOutbound: context.raw.result.data.outboundDependencies?.length || 0
        }, state.selectedDepth || 2);
      }
    }
  }
```

#### NEW STRING:
```javascript
    // Render tree view with clusters (new) or legacy grouped table
    const rawData = context.raw?.result?.data;
    const clusters = {
      inbound: rawData?.inboundClusters || [],
      outbound: rawData?.outboundClusters || []
    };
    renderGroupedImpactTable(context.impact?.items || [], clusters);
    renderDetailPanel(context);
    renderWorkflowSteps('review-results');

    // Update graph with CLUSTER nodes (not individual nodes)
    if (rawData) {
      const graphData = transformClustersToGraphFormat(
        context.target?.targetName || context.target?.displayLabel,
        clusters
      );
      if (graphData.nodes.length > 0) {
        lastGraphData = graphData;
        renderImpactGraph(graphData);
        updateGraphStats({
          totalInbound: rawData.inboundSummary?.total || rawData.inboundDependents?.length || 0,
          totalOutbound: rawData.outboundSummary?.total || rawData.outboundDependencies?.length || 0
        }, state.selectedDepth || 2);
      }
    }
  }

  /**
   * Transform cluster data to graph format (aggregated nodes)
   */
  function transformClustersToGraphFormat(centerName, clusters) {
    const nodes = [];
    const edges = [];

    // Add center node
    const centerId = `center_${centerName}`;
    nodes.push({
      data: {
        id: centerId,
        label: centerName,
        type: centerName?.includes('.') ? 'Field' : 'Object',
        isCenter: true
      }
    });

    // Add inbound cluster nodes
    (clusters.inbound || []).forEach(cluster => {
      const nodeId = cluster.id;
      nodes.push({
        data: {
          id: nodeId,
          label: `${cluster.type} (${cluster.count})`,
          type: cluster.type,
          direction: 'inbound',
          count: cluster.count,
          risk: cluster.risk,
          isCluster: true
        }
      });
      edges.push({
        data: {
          id: `edge_${nodeId}_${centerId}`,
          source: nodeId,
          target: centerId,
          edgeType: Object.keys(cluster.byRefType || {})[0] || 'USES'
        }
      });
    });

    // Add outbound cluster nodes
    (clusters.outbound || []).forEach(cluster => {
      const nodeId = cluster.id;
      nodes.push({
        data: {
          id: nodeId,
          label: `${cluster.type} (${cluster.count})`,
          type: cluster.type,
          direction: 'outbound',
          count: cluster.count,
          risk: cluster.risk,
          isCluster: true
        }
      });
      edges.push({
        data: {
          id: `edge_${centerId}_${nodeId}`,
          source: centerId,
          target: nodeId,
          edgeType: Object.keys(cluster.byRefType || {})[0] || 'USES'
        }
      });
    });

    return { nodes, edges };
  }
```


---
### Edit #48
**Line:** 34374
**Timestamp:** 2026-01-12T20:29:05.468Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Create Cytoscape instance
    graphInstance = cytoscape({
      container,
      elements: [...graphData.nodes, ...graphData.edges],
      style: [
        {
          selector: 'node',
          style: {
            'background-color': (ele) => graphTypeColors[ele.data('type')] || '#718096',
            'label': 'data(label)',
            'color': '#ffffff',
            'text-valign': 'bottom',
            'text-halign': 'center',
            'font-size': '10px',
            'text-margin-y': '5px',
            'width': (ele) => ele.data('isCenter') ? 50 : 30,
            'height': (ele) => ele.data('isCenter') ? 50 : 30,
            'border-width': (ele) => ele.data('isCenter') ? 4 : 0,
            'border-color': '#ffffff'
          }
        },
        {
          selector: 'edge',
          style: {
            'width': 1.5,
            'line-color': '#4a5568',
            'target-arrow-color': '#4a5568',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            'opacity': 0.7
          }
        },
        {
          selector: 'node:selected',
          style: {
            'border-width': 3,
            'border-color': '#667eea'
```

#### NEW STRING:
```javascript
    // Risk colors for cluster nodes
    const riskNodeColors = {
      high: '#e74c3c',
      medium: '#f39c12',
      low: '#718096'
    };

    // Create Cytoscape instance
    graphInstance = cytoscape({
      container,
      elements: [...graphData.nodes, ...graphData.edges],
      style: [
        {
          selector: 'node',
          style: {
            'background-color': (ele) => {
              // Cluster nodes: color by risk
              if (ele.data('isCluster')) {
                return riskNodeColors[ele.data('risk')] || graphTypeColors[ele.data('type')] || '#718096';
              }
              return graphTypeColors[ele.data('type')] || '#718096';
            },
            'label': 'data(label)',
            'color': '#ffffff',
            'text-valign': 'bottom',
            'text-halign': 'center',
            'font-size': (ele) => ele.data('isCluster') ? '11px' : '10px',
            'font-weight': (ele) => ele.data('isCluster') ? 'bold' : 'normal',
            'text-margin-y': '5px',
            'width': (ele) => {
              if (ele.data('isCenter')) return 60;
              if (ele.data('isCluster')) return 45;
              return 30;
            },
            'height': (ele) => {
              if (ele.data('isCenter')) return 60;
              if (ele.data('isCluster')) return 45;
              return 30;
            },
            'border-width': (ele) => {
              if (ele.data('isCenter')) return 4;
              if (ele.data('isCluster') && ele.data('risk') === 'high') return 3;
              return 0;
            },
            'border-color': (ele) => {
              if (ele.data('isCenter')) return '#ffffff';
              if (ele.data('risk') === 'high') return '#c0392b';
              return '#ffffff';
            }
          }
        },
        {
          selector: 'edge',
          style: {
            'width': 2,
            'line-color': '#4a5568',
            'target-arrow-color': '#4a5568',
            'target-arrow-shape': 'triangle',
            'curve-style': 'bezier',
            'opacity': 0.7
          }
        },
        {
          selector: 'node:selected',
          style: {
            'border-width': 3,
            'border-color': '#667eea'
```


---
### Edit #49
**Line:** 34417
**Timestamp:** 2026-01-12T20:36:39.570Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  const state = {
    orgId: null,
    targets: [],
    typeaheadVisible: false,
    currentContext: null,
    targetSearchAbort: null,
    selectedTarget: null,
    selectedDepth: 2,
  };
```

#### NEW STRING:
```javascript
  const state = {
    orgId: null,
    targets: [],
    typeaheadVisible: false,
    currentContext: null,
    targetSearchAbort: null,
    selectedTarget: null,
    selectedDepth: 2,
    activeRefTypeFilter: 'ALL',
    cachedClusters: null,  // Store clusters for re-filtering
  };
```


---
### Edit #50
**Line:** 34421
**Timestamp:** 2026-01-12T20:36:56.094Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Wire up the Run Full Analysis button (results panel)
    const fullAnalysisBtn = document.getElementById('runFullAnalysisBtn');
    if (fullAnalysisBtn) {
      fullAnalysisBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : state.selectedDepth || 2;
          state.selectedDepth = depth;
          runImpactAnalysis(state.selectedTarget, depth);
        } else {
          showError('Please select a target first.');
        }
      });
    }
  }
```

#### NEW STRING:
```javascript
    // Wire up the Run Full Analysis button (results panel)
    const fullAnalysisBtn = document.getElementById('runFullAnalysisBtn');
    if (fullAnalysisBtn) {
      fullAnalysisBtn.addEventListener('click', () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector('input[name="depthOptionResults"]:checked');
          const depth = depthRadio ? parseInt(depthRadio.value, 10) : state.selectedDepth || 2;
          state.selectedDepth = depth;
          runImpactAnalysis(state.selectedTarget, depth);
        } else {
          showError('Please select a target first.');
        }
      });
    }

    // Wire up refType filter buttons
    wireRefTypeFilters();
  }

  /**
   * Wire up refType filter button click handlers
   */
  function wireRefTypeFilters() {
    const filterContainer = document.getElementById('refTypeFilters');
    if (!filterContainer) return;

    filterContainer.querySelectorAll('.reftype-filter').forEach(btn => {
      btn.addEventListener('click', () => {
        // Update active state
        filterContainer.querySelectorAll('.reftype-filter').forEach(b => b.classList.remove('active'));
        btn.classList.add('active');

        // Store active filter
        state.activeRefTypeFilter = btn.dataset.reftype;

        // Re-render with filter applied
        if (state.cachedClusters) {
          const filteredClusters = applyRefTypeFilter(state.cachedClusters, state.activeRefTypeFilter);
          const tbody = document.getElementById('impactTableBody');
          if (tbody) {
            renderClusterTreeView(tbody, filteredClusters);
          }
        }
      });
    });
  }

  /**
   * Apply refType filter to clusters
   * Returns filtered clusters where each cluster only contains items matching the refType
   */
  function applyRefTypeFilter(clusters, refTypeFilter) {
    if (refTypeFilter === 'ALL') {
      return clusters;
    }

    const filterClusterArray = (clusterArray) => {
      return clusterArray
        .map(cluster => {
          // Check if this cluster has any items matching the filter
          const hasMatch = cluster.byRefType && cluster.byRefType[refTypeFilter];
          if (!hasMatch) return null;

          // Filter topItems to only those matching the refType
          const filteredItems = (cluster.topItems || []).filter(item => {
            const itemRefType = item.refType || 'USES';
            return itemRefType === refTypeFilter;
          });

          // Return cluster with filtered count and items
          return {
            ...cluster,
            count: cluster.byRefType[refTypeFilter] || 0,
            topItems: filteredItems,
            byRefType: { [refTypeFilter]: cluster.byRefType[refTypeFilter] }
          };
        })
        .filter(Boolean);  // Remove nulls
    };

    return {
      inbound: filterClusterArray(clusters.inbound || []),
      outbound: filterClusterArray(clusters.outbound || [])
    };
  }
```


---
### Edit #51
**Line:** 34425
**Timestamp:** 2026-01-12T20:37:06.707Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Render tree view with clusters (new) or legacy grouped table
    const rawData = context.raw?.result?.data;
    const clusters = {
      inbound: rawData?.inboundClusters || [],
      outbound: rawData?.outboundClusters || []
    };
    renderGroupedImpactTable(context.impact?.items || [], clusters);
```

#### NEW STRING:
```javascript
    // Render tree view with clusters (new) or legacy grouped table
    const rawData = context.raw?.result?.data;
    const clusters = {
      inbound: rawData?.inboundClusters || [],
      outbound: rawData?.outboundClusters || []
    };
    // Cache clusters for filtering
    state.cachedClusters = clusters;
    state.activeRefTypeFilter = 'ALL';  // Reset filter on new analysis

    // Reset filter buttons to "All"
    const filterContainer = document.getElementById('refTypeFilters');
    if (filterContainer) {
      filterContainer.querySelectorAll('.reftype-filter').forEach(b => b.classList.remove('active'));
      filterContainer.querySelector('[data-reftype="ALL"]')?.classList.add('active');
    }

    renderGroupedImpactTable(context.impact?.items || [], clusters);
```


---
### Edit #52
**Line:** 34441
**Timestamp:** 2026-01-12T20:37:49.370Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Cache clusters for filtering
    state.cachedClusters = clusters;
    state.activeRefTypeFilter = 'ALL';  // Reset filter on new analysis
```

#### NEW STRING:
```javascript
    // Cache clusters for filtering
    state.cachedClusters = clusters;
    state.activeRefTypeFilter = 'ALL';  // Reset filter on new analysis

    // Cache raw items for drill-down (all items, not just top 5)
    state.cachedRawItems = {
      inbound: rawData?.inboundDependents || [],
      outbound: rawData?.outboundDependencies || []
    };
```


---
### Edit #53
**Line:** 34445
**Timestamp:** 2026-01-12T20:38:19.633Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
        if (cluster.topItems?.length) {
          cluster.topItems.forEach((item, idx) => {
            html += `
              <tr class="group-item" data-group="${groupId}" style="display: none;">
                <td class="ps-4"><i class="bi ${icon} me-1 text-muted"></i>${cluster.type}</td>
                <td><strong>${item.name || 'Unknown'}</strong></td>
                <td><span class="badge ${getRefTypeBadgeClass(item.refType, null)}">${item.refType || 'USES'}</span></td>
                <td class="text-muted small">Review for impact</td>
                <td><span class="badge bg-${riskColors[cluster.risk] || 'secondary'}">${cluster.risk}</span></td>
              </tr>
            `;
          });
          // Show "more" indicator if there are more items
          if (cluster.count > cluster.topItems.length) {
            html += `
              <tr class="group-item" data-group="${groupId}" style="display: none;">
                <td colspan="5" class="ps-4 text-muted fst-italic">
                  <i class="bi bi-three-dots me-1"></i>+ ${cluster.count - cluster.topItems.length} more ${cluster.type} items
                </td>
              </tr>
            `;
          }
        }
      });
    }

    // Render outbound clusters
    if (clusters.outbound?.length) {
      html += `<tr class="table-success"><td colspan="5"><strong><i class="bi bi-arrow-up-right me-2"></i>OUTBOUND</strong> (what this target depends on)</td></tr>`;

      const sortedOutbound = [...clusters.outbound].sort((a, b) => {
        const riskOrder = { high: 0, medium: 1, low: 2 };
        if (riskOrder[a.risk] !== riskOrder[b.risk]) return riskOrder[a.risk] - riskOrder[b.risk];
        return b.count - a.count;
      });

      sortedOutbound.forEach(cluster => {
        const icon = typeIcons[cluster.type] || 'bi-file-earmark';
        const groupId = `cluster_${cluster.direction}_${cluster.type}`.replace(/[^a-z0-9_]/gi, '_');
        totalItems += cluster.count;

        html +=...[TRUNCATED]
```

#### NEW STRING:
```javascript
        if (cluster.topItems?.length) {
          cluster.topItems.forEach((item, idx) => {
            html += `
              <tr class="group-item" data-group="${groupId}" style="display: none;">
                <td class="ps-4"><i class="bi ${icon} me-1 text-muted"></i>${cluster.type}</td>
                <td><strong>${item.name || 'Unknown'}</strong></td>
                <td><span class="badge ${getRefTypeBadgeClass(item.refType, null)}">${item.refType || 'USES'}</span></td>
                <td class="text-muted small">Review for impact</td>
                <td><span class="badge bg-${riskColors[cluster.risk] || 'secondary'}">${cluster.risk}</span></td>
              </tr>
            `;
          });
          // Show "more" indicator if there are more items - CLICKABLE for drill-down
          if (cluster.count > cluster.topItems.length) {
            const remaining = cluster.count - cluster.topItems.length;
            html += `
              <tr class="group-item group-more-row" data-group="${groupId}" data-type="${cluster.type}" data-direction="inbound" style="display: none; cursor: pointer;">
                <td colspan="5" class="ps-4 text-primary">
                  <i class="bi bi-plus-circle me-1"></i><strong>Show all ${remaining} more ${cluster.type} items</strong>
                </td>
              </tr>
            `;
          }
        }
      });
    }

    // Render outbound clusters
    if (clusters.outbound?.length) {
      html += `<tr class="table-success"><td colspan="5"><strong><i class="bi bi-arrow-up-right me-2"></i>OUTBOUND</strong> (what this target depends on)</td></tr>`;

      const sortedOutbound = [...clusters.outbound].sort((a, b) => {
        const riskOrder = { high: 0, medium: 1, low: 2 };
        if (riskOrder[a.risk] !== riskOrder[b.risk]) return riskOrder[a.risk] - riskOrder[b.risk];
        return b.count - a.count;
      });

      sortedOutbound.forEach(cluster => {
        const icon = typeIcons[cluster.type] || 'bi-file-earmark';
        const groupId = `cluster_${cluster.direction}_${cluster.type}`.replace(/[^a-z0-9_]/gi, '_');
        totalItems += cluster.count;

        html += `
          <tr class="group-header" data-group="${groupId}" style="cursor: pointer;">
            <td colspan="5">
              <div class="d-flex align-items-center justify-content-between">
                <div class="d-flex align-items-center gap-2">
                  <i class="bi bi-chevron-right group-toggle" data-group="${groupId}"></i>
                  <i class="bi ${icon} text-success"></i>
                  <strong>${cluster.type}</strong>
                  <span class="badge bg-success">${cluster.count}</span>
                  <span class="badge bg-${riskColors[cluster.risk] || 'secondary'}">${cluster.risk?.toUpperCase()}</span>
                </div>
                <div class="d-flex gap-1 flex-wrap">
                  ${formatRefTypes(cluster.byRefType)}
                </div>
              </div>
            </td>
          </tr>
        `;

        if (cluster.topItems?.length) {
          cluster.topItems.forEach((item, idx) => {
            html += `
              <tr class="group-item" data-group="${groupId}" style="display: none;">
                <td class="ps-4"><i class="bi ${icon} me-1 text-muted"></i>${cluster.type}</td>
                <td><strong>${item.name || 'Unknown'}</strong></td>
                <td><span class="badge ${getRefTypeBadgeClass(item.refType, null)}">${item.refType || 'USES'}</span></td>
                <td class="text-muted small">Dependency</td>
                <td><span class="badge bg-${riskColors[cluster.risk] || 'secondary'}">${cluster.risk}</span></td>
              </tr>
            `;
          });
          if (cluster.count > cluster.topItems.length) {
            const remaining = cluster.count - cluster.topItems.length;
            html += `
              <tr class="group-item group-more-row" data-group="${groupId}" data-type="${cluster.type}" data-direction="outbound" style="display: none; cursor: pointer;">
                <td colspan="5" class="ps-4 text-primary">
                  <i class="bi bi-plus-circle me-1"></i><strong>Show all ${remaining} more ${cluster.type} items</strong>
                </td>
              </tr>
            `;
          }
        }
      });
    }
```


---
### Edit #54
**Line:** 34449
**Timestamp:** 2026-01-12T20:38:43.301Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  /**
   * Wire up expand/collapse for tree view
   */
  function wireTreeToggleHandlers(tbody) {
    tbody.querySelectorAll('.group-header').forEach(header => {
      header.addEventListener('click', () => {
        const groupId = header.dataset.group;
        const toggle = header.querySelector('.group-toggle');
        const items = tbody.querySelectorAll(`.group-item[data-group="${groupId}"]`);
        const isCollapsed = toggle.classList.contains('bi-chevron-right');

        if (isCollapsed) {
          // Expand
          toggle.classList.remove('bi-chevron-right');
          toggle.classList.add('bi-chevron-down');
          items.forEach(item => item.style.display = '');
        } else {
          // Collapse
          toggle.classList.remove('bi-chevron-down');
          toggle.classList.add('bi-chevron-right');
          items.forEach(item => item.style.display = 'none');
        }
      });
    });
  }
```

#### NEW STRING:
```javascript
  /**
   * Wire up expand/collapse for tree view
   */
  function wireTreeToggleHandlers(tbody) {
    tbody.querySelectorAll('.group-header').forEach(header => {
      header.addEventListener('click', () => {
        const groupId = header.dataset.group;
        const toggle = header.querySelector('.group-toggle');
        const items = tbody.querySelectorAll(`.group-item[data-group="${groupId}"]`);
        const isCollapsed = toggle.classList.contains('bi-chevron-right');

        if (isCollapsed) {
          // Expand
          toggle.classList.remove('bi-chevron-right');
          toggle.classList.add('bi-chevron-down');
          items.forEach(item => item.style.display = '');
        } else {
          // Collapse
          toggle.classList.remove('bi-chevron-down');
          toggle.classList.add('bi-chevron-right');
          items.forEach(item => item.style.display = 'none');
        }
      });
    });

    // Wire up "Show all X more" rows for drill-down
    tbody.querySelectorAll('.group-more-row').forEach(row => {
      row.addEventListener('click', (e) => {
        e.stopPropagation();  // Prevent header collapse
        expandAllItemsForCluster(tbody, row);
      });
    });
  }

  /**
   * Expand to show ALL items for a cluster (drill-down)
   */
  function expandAllItemsForCluster(tbody, moreRow) {
    const groupId = moreRow.dataset.group;
    const type = moreRow.dataset.type;
    const direction = moreRow.dataset.direction;

    // Get all raw items for this type and direction
    const rawItems = state.cachedRawItems?.[direction] || [];
    const allItemsForType = rawItems.filter(item => item.type === type);

    if (allItemsForType.length === 0) {
      moreRow.innerHTML = `<td colspan="5" class="ps-4 text-muted fst-italic">No additional items found</td>`;
      return;
    }

    // Get already-shown items (topItems)
    const existingItems = tbody.querySelectorAll(`.group-item[data-group="${groupId}"]:not(.group-more-row)`);
    const shownNames = new Set();
    existingItems.forEach(row => {
      const nameCell = row.querySelector('td:nth-child(2) strong');
      if (nameCell) shownNames.add(nameCell.textContent);
    });

    // Get the cluster's icon and risk
    const cluster = (state.cachedClusters?.[direction] || []).find(c => c.type === type);
    const typeIcons = {
      Flow: 'bi-diagram-3',
      ApexTrigger: 'bi-lightning',
      ApexClass: 'bi-code-square',
      Layout: 'bi-layout-text-window',
      Report: 'bi-file-earmark-bar-graph',
      ValidationRule: 'bi-shield-check',
      Field: 'bi-input-cursor-text',
      Object: 'bi-table',
      Profile: 'bi-person-badge',
      PermissionSet: 'bi-key'
    };
    const icon = typeIcons[type] || 'bi-file-earmark';
    const riskColors = { high: 'danger', critical: 'danger', medium: 'warning', low: 'secondary' };
    const risk = cluster?.risk || 'low';

    // Build HTML for remaining items (those not already shown)
    let newRowsHtml = '';
    let addedCount = 0;
    allItemsForType.forEach(item => {
      const itemName = item.name || 'Unknown';
      if (!shownNames.has(itemName)) {
        newRowsHtml += `
          <tr class="group-item expanded-item" data-group="${groupId}" style="">
            <td class="ps-4"><i class="bi ${icon} me-1 text-muted"></i>${type}</td>
            <td><strong>${itemName}</strong></td>
            <td><span class="badge ${getRefTypeBadgeClass(item.refType, item.edgeType)}">${item.refType || item.edgeType || 'USES'}</span></td>
            <td class="text-muted small">${direction === 'inbound' ? 'Review for impact' : 'Dependency'}</td>
            <td><span class="badge bg-${riskColors[risk]}">${risk}</span></td>
          </tr>
        `;
        addedCount++;
      }
    });

    if (addedCount > 0) {
      // Replace the "more" row with the expanded items
      moreRow.outerHTML = newRowsHtml;
    } else {
      moreRow.innerHTML = `<td colspan="5" class="ps-4 text-muted fst-italic">All items already displayed</td>`;
    }
  }
```


---
### Edit #55
**Line:** 34484
**Timestamp:** 2026-01-12T20:44:52.115Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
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
```

#### NEW STRING:
```javascript
  function renderDetailPanel(context) {
    const topFindings = context.summary?.topFindings || context.raw?.result?.data?.analysis?.topFindings || [];
    const keyPoints = context.summary?.keyPoints || context.raw?.result?.data?.analysis?.keyPoints || [];
    const recommendations = context.summary?.recommendations || context.raw?.result?.data?.analysis?.recommendations || [];

    // Render top findings with severity badges
    const findingsEl = document.getElementById('topFindings');
    if (findingsEl) {
      if (topFindings.length) {
        const severityConfig = {
          critical: { icon: 'bi-exclamation-octagon-fill', bg: 'danger', text: 'white' },
          high: { icon: 'bi-exclamation-triangle-fill', bg: 'warning', text: 'dark' },
          medium: { icon: 'bi-info-circle-fill', bg: 'info', text: 'white' },
          low: { icon: 'bi-check-circle-fill', bg: 'secondary', text: 'white' }
        };

        findingsEl.innerHTML = topFindings.map(finding => {
          const severity = (finding.severity || 'medium').toLowerCase();
          const config = severityConfig[severity] || severityConfig.medium;
          return `
            <div class="finding-item finding-${severity} mb-2">
              <div class="d-flex align-items-start gap-2">
                <span class="badge bg-${config.bg} text-${config.text} finding-badge">
                  <i class="bi ${config.icon} me-1"></i>${severity.toUpperCase()}
                </span>
                <span class="finding-message">${finding.message}</span>
              </div>
            </div>
          `;
        }).join('');
      } else {
        findingsEl.innerHTML = '<div class="text-muted small">No critical findings detected.</div>';
      }
    }

    // Render key points
    elements.summaryKeyPoints.innerHTML = keyPoints.length
      ? `<ul class="key-points-list">${keyPoints.map((point) => `<li>${point}</li>`).join('')}</ul>`
      : '<p class="text-muted">No insights provided.</p>';

    // Render recommendations
    elements.recommendationsList.innerHTML = recommendations.length
      ? recommendations.map((rec) => `<li>${rec}</li>`).join('')
      : '<li>No recommendations generated.</li>';

    // Advance workflow to "Take Action" step
    renderWorkflowSteps('take-action');
  }
```


---
### Edit #56
**Line:** 34496
**Timestamp:** 2026-01-12T20:45:31.551Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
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
```

#### NEW STRING:
```javascript
  function renderWorkflowSteps(activeStep) {
    const stepOrder = ['select-capability', 'select-target', 'review-results', 'take-action'];
    const activeIndex = stepOrder.indexOf(activeStep);

    elements.workflowSteps.forEach((step) => {
      const stepId = step.getAttribute('data-step');
      const stepIndex = stepOrder.indexOf(stepId);

      step.classList.remove('completed', 'active');

      if (stepId === activeStep) {
        step.classList.add('active');
      } else if (stepIndex < activeIndex && stepIndex >= 0) {
        // All previous steps are completed
        step.classList.add('completed');
      }
    });
  }
```


---
### Edit #57
**Line:** 34522
**Timestamp:** 2026-01-12T20:49:50.347Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  function renderDetailPanel(context) {
    const topFindings = context.summary?.topFindings || context.raw?.result?.data?.analysis?.topFindings || [];
    const keyPoints = context.summary?.keyPoints || context.raw?.result?.data?.analysis?.keyPoints || [];
    const recommendations = context.summary?.recommendations || context.raw?.result?.data?.analysis?.recommendations || [];

    // Render top findings with severity badges
    const findingsEl = document.getElementById('topFindings');
    if (findingsEl) {
      if (topFindings.length) {
        const severityConfig = {
          critical: { icon: 'bi-exclamation-octagon-fill', bg: 'danger', text: 'white' },
          high: { icon: 'bi-exclamation-triangle-fill', bg: 'warning', text: 'dark' },
          medium: { icon: 'bi-info-circle-fill', bg: 'info', text: 'white' },
          low: { icon: 'bi-check-circle-fill', bg: 'secondary', text: 'white' }
        };

        findingsEl.innerHTML = topFindings.map(finding => {
          const severity = (finding.severity || 'medium').toLowerCase();
          const config = severityConfig[severity] || severityConfig.medium;
          return `
            <div class="finding-item finding-${severity} mb-2">
              <div class="d-flex align-items-start gap-2">
                <span class="badge bg-${config.bg} text-${config.text} finding-badge">
                  <i class="bi ${config.icon} me-1"></i>${severity.toUpperCase()}
                </span>
                <span class="finding-message">${finding.message}</span>
              </div>
            </div>
          `;
        }).join('');
      } else {
        findingsEl.innerHTML = '<div class="text-muted small">No critical findings detected.</div>';
      }
    }

    // Render key points
    elements.summaryKeyPoints.innerHTML = keyPoints.length
      ? `<ul class="key-points-list">${keyPoints.map((point) => `<li>${point}</li>`).join('')}</ul>`
      : '<p class="text-muted">No insights provided.</p>';

    //...[TRUNCATED]
```

#### NEW STRING:
```javascript
  function renderDetailPanel(context) {
    let topFindings = context.summary?.topFindings || context.raw?.result?.data?.analysis?.topFindings || [];
    let keyPoints = context.summary?.keyPoints || context.raw?.result?.data?.analysis?.keyPoints || [];
    const recommendations = context.summary?.recommendations || context.raw?.result?.data?.analysis?.recommendations || [];

    // Parse severity-tagged findings from keyPoints if topFindings is empty
    // LLM sometimes returns "[CRITICAL] message" format in keyPoints
    if (topFindings.length === 0 && keyPoints.length > 0) {
      const severityPattern = /^\[?(CRITICAL|HIGH|MEDIUM|LOW)\]?\s*(.+)$/i;
      const parsedFindings = [];
      const remainingKeyPoints = [];

      keyPoints.forEach(point => {
        const match = point.match(severityPattern);
        if (match) {
          parsedFindings.push({
            severity: match[1].toLowerCase(),
            message: match[2].trim()
          });
        } else {
          remainingKeyPoints.push(point);
        }
      });

      if (parsedFindings.length > 0) {
        topFindings = parsedFindings;
        keyPoints = remainingKeyPoints;
      }
    }

    // Render top findings with severity badges
    const findingsEl = document.getElementById('topFindings');
    if (findingsEl) {
      if (topFindings.length) {
        const severityConfig = {
          critical: { icon: 'bi-exclamation-octagon-fill', bg: 'danger', text: 'white' },
          high: { icon: 'bi-exclamation-triangle-fill', bg: 'warning', text: 'dark' },
          medium: { icon: 'bi-info-circle-fill', bg: 'info', text: 'white' },
          low: { icon: 'bi-check-circle-fill', bg: 'secondary', text: 'white' }
        };

        findingsEl.innerHTML = topFindings.map(finding => {
          const severity = (finding.severity || 'medium').toLowerCase();
          const config = severityConfig[severity] || severityConfig.medium;
          return `
            <div class="finding-item finding-${severity} mb-2">
              <div class="d-flex align-items-start gap-2">
                <span class="badge bg-${config.bg} text-${config.text} finding-badge">
                  <i class="bi ${config.icon} me-1"></i>${severity.toUpperCase()}
                </span>
                <span class="finding-message">${finding.message}</span>
              </div>
            </div>
          `;
        }).join('');
      } else {
        findingsEl.innerHTML = '<div class="text-muted small">No critical findings detected.</div>';
      }
    }

    // Render remaining key points (those without severity tags)
    elements.summaryKeyPoints.innerHTML = keyPoints.length
      ? `<ul class="key-points-list">${keyPoints.map((point) => `<li>${point}</li>`).join('')}</ul>`
      : '<p class="text-muted">Analysis complete.</p>';

    // Render recommendations
    elements.recommendationsList.innerHTML = recommendations.length
      ? recommendations.map((rec) => `<li>${rec}</li>`).join('')
      : '<li>No recommendations generated.</li>';

    // Advance workflow to "Take Action" step
    renderWorkflowSteps('take-action');
  }
```


---
### Edit #58
**Line:** 34538
**Timestamp:** 2026-01-12T21:27:26.892Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  function wireActions() {
    document.getElementById('exportReportBtn')?.addEventListener('click', exportReport);
    document.getElementById('shareContextBtn')?.addEventListener('click', shareContext);
    document.getElementById('btnExportSummary')?.addEventListener('click', exportReport);
    document.getElementById('btnShareImpact')?.addEventListener('click', shareContext);
```

#### NEW STRING:
```javascript
  function wireActions() {
    document.getElementById('exportReportBtn')?.addEventListener('click', exportReport);
    document.getElementById('shareContextBtn')?.addEventListener('click', shareContext);
    document.getElementById('btnExportSummary')?.addEventListener('click', exportReport);
    document.getElementById('btnShareImpact')?.addEventListener('click', shareContext);
    document.getElementById('btnGenerateReport')?.addEventListener('click', generateHtmlReport);
    document.getElementById('btnSimulateChange')?.addEventListener('click', openSimulateChangeModal);
```


---
### Edit #59
**Line:** 34542
**Timestamp:** 2026-01-12T21:28:23.292Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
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
```

#### NEW STRING:
```javascript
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

  /**
   * Generate a formatted HTML report for download/print
   */
  function generateHtmlReport() {
    if (!state.currentContext && !state.cachedClusters) {
      alert('Run change impact analysis first.');
      return;
    }

    const ctx = state.currentContext || {};
    const targetName = ctx.target?.targetName || ctx.target?.displayLabel || 'Unknown Target';
    const timestamp = new Date().toLocaleString();

    // Parse findings from keyPoints
    let findings = [];
    const keyPoints = ctx.summary?.keyPoints || [];
    const severityPattern = /^\[?(CRITICAL|HIGH|MEDIUM|LOW)\]?\s*(.+)$/i;
    keyPoints.forEach(point => {
      const match = point.match(severityPattern);
      if (match) {
        findings.push({ severity: match[1].toUpperCase(), message: match[2].trim() });
      }
    });

    // Build cluster summary
    const clusters = state.cachedClusters || {};
    let clusterHtml = '';

    if (clusters.inbound?.length) {
      clusterHtml += '<h3>Inbound Dependencies (What depends on this target)</h3><table><thead><tr><th>Type</th><th>Count</th><th>Risk</th><th>Relationships</th></tr></thead><tbody>';
      clusters.inbound.forEach(c => {
        const refTypes = Object.keys(c.byRefType || {}).join(', ') || 'USES';
        clusterHtml += `<tr><td>${c.type}</td><td>${c.count}</td><td class="${c.risk}">${c.risk?.toUpperCase()}</td><td>${refTypes}</td></tr>`;
      });
      clusterHtml += '</tbody></table>';
    }

    if (clusters.outbound?.length) {
      clusterHtml += '<h3>Outbound Dependencies (What this target depends on)</h3><table><thead><tr><th>Type</th><th>Count</th><th>Risk</th><th>Relationships</th></tr></thead><tbody>';
      clusters.outbound.forEach(c => {
        const refTypes = Object.keys(c.byRefType || {}).join(', ') || 'USES';
        clusterHtml += `<tr><td>${c.type}</td><td>${c.count}</td><td class="${c.risk}">${c.risk?.toUpperCase()}</td><td>${refTypes}</td></tr>`;
      });
      clusterHtml += '</tbody></table>';
    }

    // Build findings HTML
    let findingsHtml = findings.length ? findings.map(f =>
      `<div class="finding ${f.severity.toLowerCase()}"><span class="badge">${f.severity}</span> ${f.message}</div>`
    ).join('') : '<p>No critical findings detected.</p>';

    // Build recommendations HTML
    const recommendations = ctx.summary?.recommendations || [];
    let recsHtml = recommendations.length
      ? '<ol>' + recommendations.map(r => `<li>${r}</li>`).join('') + '</ol>'
      : '<p>No recommendations generated.</p>';

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Change Impact Report - ${targetName}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 900px; margin: 0 auto; padding: 40px 20px; color: #1f2937; line-height: 1.6; }
    h1 { color: #111827; border-bottom: 3px solid #4f46e5; padding-bottom: 12px; }
    h2 { color: #374151; margin-top: 32px; }
    h3 { color: #4b5563; margin-top: 24px; }
    .meta { color: #6b7280; font-size: 0.9rem; margin-bottom: 24px; }
    .summary-cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin: 24px 0; }
    .card { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; text-align: center; }
    .card .value { font-size: 2rem; font-weight: 700; color: #111827; }
    .card .label { font-size: 0.8rem; color: #6b7280; text-transform: uppercase; }
    .finding { padding: 12px 16px; margin: 8px 0; border-radius: 8px; border-left: 4px solid; }
    .finding.critical { background: #fef2f2; border-color: #dc2626; }
    .finding.high { background: #fffbeb; border-color: #f59e0b; }
    .finding.medium { background: #ecfeff; border-color: #06b6d4; }
    .finding.low { background: #f8fafc; border-color: #64748b; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 700; margin-right: 8px; color: white; }
    .finding.critical .badge { background: #dc2626; }
    .finding.high .badge { background: #f59e0b; color: #111; }
    .finding.medium .badge { background: #06b6d4; }
    .finding.low .badge { background: #64748b; }
    table { width: 100%; border-collapse: collapse; margin: 16px 0; }
    th, td { padding: 10px 12px; text-align: left; border-bottom: 1px solid #e5e7eb; }
    th { background: #f9fafb; font-weight: 600; }
    .high { color: #dc2626; font-weight: 600; }
    .med...[TRUNCATED]
```


---
### Edit #60
**Line:** 34567
**Timestamp:** 2026-01-12T21:38:56.785Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  // Global function for simulation button
  window.runSimulation = function() {
    const changeType = document.getElementById('simChangeType')?.value || 'modify';
    const description = document.getElementById('simDescription')?.value || '';
    const targetName = state.selectedTarget?.targetName || state.currentContext?.target?.targetName || 'Unknown';

    // Close modal
    document.getElementById('simulateChangeModal')?.remove();

    // Re-run analysis with the new change type
    if (state.selectedTarget) {
      // Update the analysis context
      alert(`Simulation initiated for ${changeType.toUpperCase()} on ${targetName}.\n\nThis would re-run the impact analysis with the "${changeType}" change type to show different risk levels and recommendations.\n\nFull simulation engine coming soon!`);
    }
  };
```

#### NEW STRING:
```javascript
  // Global function for simulation button
  window.runSimulation = async function() {
    const changeType = document.getElementById('simChangeType')?.value || 'modify';
    const description = document.getElementById('simDescription')?.value || '';

    // Close modal
    document.getElementById('simulateChangeModal')?.remove();

    // Re-run analysis with the selected change type
    if (state.selectedTarget) {
      // Show loading
      showLoading();

      try {
        const depth = state.selectedDepth || 2;
        const response = await fetch('/api/capabilities/change-impact/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orgId: state.orgId,
            target: state.selectedTarget.targetName,
            targetId: state.selectedTarget.nodeId,
            targetType: state.selectedTarget.type,
            changeType: changeType,  // Use the selected simulation type
            maxDepth: depth,
            displayLabel: state.selectedTarget.displayLabel || state.selectedTarget.targetName
          })
        });

        if (!response.ok) {
          throw new Error(`Simulation failed: ${response.statusText}`);
        }

        const result = await response.json();

        // Build context with simulation note
        const ctx = buildChangeImpactContext(result, state.selectedTarget, {});
        ctx.simulationMode = true;
        ctx.changeType = changeType;
        ctx.simulationDescription = description;

        // Add simulation banner to findings
        if (ctx.summary && ctx.summary.keyPoints) {
          ctx.summary.keyPoints.unshift(`[SIMULATION] Analyzing impact of ${changeType.toUpperCase()} operation on ${state.selectedTarget.targetName}`);
        }

        state.currentContext = ctx;
        renderResults(ctx);

        // Show simulation indicator
        const contextStrip = document.getElementById('contextStrip');
        if (contextStrip) {
          const simBadge = document.createElement('div');
          simBadge.className = 'context-item';
          simBadge.innerHTML = `
            <div class="text-muted small">Mode</div>
            <strong class="text-warning"><i class="bi bi-play-circle me-1"></i>Simulation: ${changeType.toUpperCase()}</strong>
          `;
          contextStrip.appendChild(simBadge);
        }

      } catch (err) {
        console.error('Simulation error:', err);
        showError(`Simulation failed: ${err.message}`);
      }
    }
  };
```


---
### Edit #61
**Line:** 34578
**Timestamp:** 2026-01-12T21:39:45.349Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  // Global function for simulation button
  window.runSimulation = async function() {
    const changeType = document.getElementById('simChangeType')?.value || 'modify';
    const description = document.getElementById('simDescription')?.value || '';

    // Close modal
    document.getElementById('simulateChangeModal')?.remove();

    // Re-run analysis with the selected change type
    if (state.selectedTarget) {
      // Show loading
      showLoading();

      try {
        const depth = state.selectedDepth || 2;
        const response = await fetch('/api/capabilities/change-impact/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orgId: state.orgId,
            target: state.selectedTarget.targetName,
            targetId: state.selectedTarget.nodeId,
            targetType: state.selectedTarget.type,
            changeType: changeType,  // Use the selected simulation type
            maxDepth: depth,
            displayLabel: state.selectedTarget.displayLabel || state.selectedTarget.targetName
          })
        });

        if (!response.ok) {
          throw new Error(`Simulation failed: ${response.statusText}`);
        }

        const result = await response.json();

        // Build context with simulation note
        const ctx = buildChangeImpactContext(result, state.selectedTarget, {});
        ctx.simulationMode = true;
        ctx.changeType = changeType;
        ctx.simulationDescription = description;

        // Add simulation banner to findings
        if (ctx.summary && ctx.summary.keyPoints) {
          ctx.summary.keyPoints.unshift(`[SIMULATION] Analyzing impact of ${changeType.toUpperCase()} operation on ${state.selectedTarget.targetName}`);
        }

        state.currentContext = ctx;
        renderResults(ctx);

        // Show simulation indicator
        const contextStrip = document.getElementById('contextStrip');
        if (contextStrip) {
...[TRUNCATED]
```

#### NEW STRING:
```javascript
  // Global function for simulation button
  window.runSimulation = async function() {
    const changeType = document.getElementById('simChangeType')?.value || 'modify';
    const description = document.getElementById('simDescription')?.value || '';

    // Close modal
    document.getElementById('simulateChangeModal')?.remove();

    // Re-run analysis with the selected change type
    if (state.selectedTarget) {
      // Show loading in table
      const tbody = document.getElementById('impactTableBody');
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4"><div class="spinner-border text-warning" role="status"></div><br><strong class="text-warning">Running ${changeType.toUpperCase()} Simulation...</strong></td></tr>`;
      }

      try {
        const depth = state.selectedDepth || 2;
        const targetName = state.selectedTarget.targetName || state.selectedTarget.displayLabel || '';
        const isField = targetName.includes('.');
        const collection = isField ? 'fields' : 'objects';
        const nodeKey = isField ? targetName.replace('.', '_') : targetName;
        const targetNodeId = `org_${state.orgId}_${collection}/${nodeKey}`;

        const response = await fetch('/api/capabilities/change-impact/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orgId: state.orgId,
            target: targetName,
            targetName: targetName,
            targetNodeId: targetNodeId,
            targetNodeKey: nodeKey,
            targetType: isField ? 'Field' : 'Object',
            changeType: changeType,  // Use the selected simulation type
            maxDepth: depth,
            displayLabel: state.selectedTarget.displayLabel || targetName
          })
        });

        const payload = await response.json();

        if (payload.success) {
          const ctx = payload.context;

          // Add simulation mode indicator
          ctx.simulationMode = true;
          ctx.changeType = changeType;
          ctx.simulationDescription = description;

          // Prepend simulation notice to keyPoints
          if (ctx.summary && ctx.summary.keyPoints) {
            ctx.summary.keyPoints.unshift(`[SIMULATION] Analyzing impact of ${changeType.toUpperCase()} operation on ${targetName}`);
          }

          state.currentContext = ctx;
          renderResults(ctx);

          // Add simulation badge to context strip
          const contextStrip = document.getElementById('contextStrip');
          if (contextStrip) {
            // Remove any existing simulation badge
            contextStrip.querySelectorAll('.sim-badge').forEach(el => el.remove());

            const simBadge = document.createElement('div');
            simBadge.className = 'context-item sim-badge';
            simBadge.innerHTML = `
              <div class="text-muted small">Mode</div>
              <strong class="text-warning"><i class="bi bi-play-circle me-1"></i>${changeType.toUpperCase()}</strong>
            `;
            contextStrip.appendChild(simBadge);
          }
        } else {
          showError(payload.error || 'Simulation failed.');
        }

      } catch (err) {
        console.error('Simulation error:', err);
        showError(`Simulation failed: ${err.message}`);
      }
    }
  };
```


---
### Edit #62
**Line:** 34605
**Timestamp:** 2026-01-12T21:42:27.936Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  // Global function for simulation button
  window.runSimulation = async function() {
    const changeType = document.getElementById('simChangeType')?.value || 'modify';
    const description = document.getElementById('simDescription')?.value || '';

    // Close modal
    document.getElementById('simulateChangeModal')?.remove();

    // Re-run analysis with the selected change type
    if (state.selectedTarget) {
      // Show loading in table
      const tbody = document.getElementById('impactTableBody');
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4"><div class="spinner-border text-warning" role="status"></div><br><strong class="text-warning">Running ${changeType.toUpperCase()} Simulation...</strong></td></tr>`;
      }

      try {
        const depth = state.selectedDepth || 2;
        const targetName = state.selectedTarget.targetName || state.selectedTarget.displayLabel || '';
        const isField = targetName.includes('.');
        const collection = isField ? 'fields' : 'objects';
        const nodeKey = isField ? targetName.replace('.', '_') : targetName;
        const targetNodeId = `org_${state.orgId}_${collection}/${nodeKey}`;

        const response = await fetch('/api/capabilities/change-impact/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orgId: state.orgId,
            target: targetName,
            targetName: targetName,
            targetNodeId: targetNodeId,
            targetNodeKey: nodeKey,
            targetType: isField ? 'Field' : 'Object',
            changeType: changeType,  // Use the selected simulation type
            maxDepth: depth,
            displayLabel: state.selectedTarget.displayLabel || targetName
          })
        });

        const payload = await response.json();

        if (payload.success) {
          const ctx = payload.context;

          // Add simulation mode indicator
 ...[TRUNCATED]
```

#### NEW STRING:
```javascript
  // Global function for simulation button
  window.runSimulation = async function() {
    const changeType = document.getElementById('simChangeType')?.value || 'modify';
    const description = document.getElementById('simDescription')?.value || '';

    // Close modal
    document.getElementById('simulateChangeModal')?.remove();

    // Re-run analysis with the selected change type
    if (state.selectedTarget) {
      // Show loading in table
      const tbody = document.getElementById('impactTableBody');
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4"><div class="spinner-border text-warning" role="status"></div><br><strong class="text-warning">Running ${changeType.toUpperCase()} Simulation...</strong></td></tr>`;
      }

      try {
        const targetName = state.selectedTarget.targetName || state.selectedTarget.displayLabel || '';

        // Use the hypothetical API for simulation (better results)
        const response = await fetch('/api/graph/hypothetical', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orgId: state.orgId,
            field: targetName,
            action: changeType  // delete, modify, rename, deprecate
          })
        });

        const result = await response.json();

        if (result.success) {
          // Show simulation results in a modal
          showSimulationResults(targetName, changeType, result, description);
        } else {
          showError(result.error || 'Simulation failed.');
        }

      } catch (err) {
        console.error('Simulation error:', err);
        showError(`Simulation failed: ${err.message}`);
      }

      // Restore the original table
      if (state.cachedClusters) {
        renderGroupedImpactTable(state.currentContext?.impact?.items || [], state.cachedClusters);
      }
    }
  };

  /**
   * Show simulation results in a detailed modal
   */
  function showSimulationResults(targetName, changeType, result, description) {
    const riskColors = {
      CRITICAL: { bg: 'danger', text: 'white', icon: 'bi-exclamation-octagon-fill' },
      HIGH: { bg: 'warning', text: 'dark', icon: 'bi-exclamation-triangle-fill' },
      MEDIUM: { bg: 'info', text: 'white', icon: 'bi-info-circle-fill' },
      LOW: { bg: 'success', text: 'white', icon: 'bi-check-circle-fill' },
      SAFE: { bg: 'success', text: 'white', icon: 'bi-shield-check' }
    };
    const riskConfig = riskColors[result.riskLevel] || riskColors.MEDIUM;

    // Build breaking changes list
    let breakingHtml = '';
    if (result.impact?.willBreak?.length > 0) {
      breakingHtml = `
        <div class="mb-3">
          <h6 class="text-danger"><i class="bi bi-x-circle-fill me-1"></i>Will Break (${result.impact.willBreak.length})</h6>
          <div style="max-height: 150px; overflow-y: auto;">
            ${result.impact.willBreak.slice(0, 15).map(item =>
              `<div class="d-flex align-items-center gap-2 py-1 border-bottom">
                <span class="badge bg-danger">${item.type}</span>
                <span>${item.name}</span>
              </div>`
            ).join('')}
            ${result.impact.willBreak.length > 15 ? `<div class="text-muted small py-1">...and ${result.impact.willBreak.length - 15} more</div>` : ''}
          </div>
        </div>
      `;
    }

    // Build lose display list
    let loseDisplayHtml = '';
    if (result.impact?.willLoseDisplay?.length > 0) {
      loseDisplayHtml = `
        <div class="mb-3">
          <h6 class="text-warning"><i class="bi bi-eye-slash me-1"></i>Will Lose Display (${result.impact.willLoseDisplay.length})</h6>
          <div style="max-height: 150px; overflow-y: auto;">
            ${result.impact.willLoseDisplay.slice(0, 10).map(item =>
              `<div class="d-flex align-items-center gap-2 py-1 border-bottom">
                <span class="badge bg-warning text-dark">${item.type}</span>
                <span>${item.name}</span>
              </div>`
            ).join('')}
            ${result.impact.willLoseDisplay.length > 10 ? `<div class="text-muted small py-1">...and ${result.impact.willLoseDisplay.length - 10} more</div>` : ''}
          </div>
        </div>
      `;
    }

    const modal = document.createElement('div');
    modal.id = 'simulationResultsModal';
    modal.style.cssText = `
      position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
      background: rgba(0,0,0,0.7); z-index: 10000;
      display: flex; align-items: center; justify-content: center;
    `;

    modal.innerHTML = `
      <div style="background: white; border-radius: 16px; width: 90%; max-width: 700px; max-height: 85vh; overflow: hidden; box-shadow: 0 25px 50px rgba(0,0,0,0.3);">
        <div style="padding: 20px 24px; background: linear-gradient(135deg, #${changeType === 'delete' ? 'dc2626' : changeType === 'rename' ? 'f59e0b' : '4f46e5'}, #${chan...[TRUNCATED]
```


---
### Edit #63
**Line:** 34618
**Timestamp:** 2026-01-12T21:45:46.769Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  // Global function for simulation button
  window.runSimulation = async function() {
    const changeType = document.getElementById('simChangeType')?.value || 'modify';
    const description = document.getElementById('simDescription')?.value || '';

    // Close modal
    document.getElementById('simulateChangeModal')?.remove();

    // Re-run analysis with the selected change type
    if (state.selectedTarget) {
      // Show loading in table
      const tbody = document.getElementById('impactTableBody');
      if (tbody) {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4"><div class="spinner-border text-warning" role="status"></div><br><strong class="text-warning">Running ${changeType.toUpperCase()} Simulation...</strong></td></tr>`;
      }

      try {
        const targetName = state.selectedTarget.targetName || state.selectedTarget.displayLabel || '';

        // Use the hypothetical API for simulation (better results)
        const response = await fetch('/api/graph/hypothetical', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orgId: state.orgId,
            field: targetName,
            action: changeType  // delete, modify, rename, deprecate
          })
        });

        const result = await response.json();

        if (result.success) {
          // Show simulation results in a modal
          showSimulationResults(targetName, changeType, result, description);
        } else {
          showError(result.error || 'Simulation failed.');
        }

      } catch (err) {
        console.error('Simulation error:', err);
        showError(`Simulation failed: ${err.message}`);
      }

      // Restore the original table
      if (state.cachedClusters) {
        renderGroupedImpactTable(state.currentContext?.impact?.items || [], state.cachedClusters);
      }
    }
  };
```

#### NEW STRING:
```javascript
  // Global function for simulation button
  window.runSimulation = async function() {
    const changeType = document.getElementById('simChangeType')?.value || 'modify';
    const description = document.getElementById('simDescription')?.value || '';

    // Close modal
    document.getElementById('simulateChangeModal')?.remove();

    // Get target from state or current context
    const target = state.selectedTarget || state.currentContext?.target;
    const targetName = target?.targetName || target?.displayLabel || state.currentContext?.raw?.result?.data?.target || '';

    console.log('Running simulation:', { changeType, targetName, target, orgId: state.orgId });

    if (!targetName) {
      alert('No target selected. Please run an analysis first.');
      return;
    }

    if (!state.orgId) {
      alert('No organization selected.');
      return;
    }

    // Show loading in table
    const tbody = document.getElementById('impactTableBody');
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4"><div class="spinner-border text-warning" role="status"></div><br><strong class="text-warning">Running ${changeType.toUpperCase()} Simulation on ${targetName}...</strong></td></tr>`;
    }

    try {
      // Use the hypothetical API for simulation (better results)
      const response = await fetch('/api/graph/hypothetical', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orgId: state.orgId,
          field: targetName,
          action: changeType  // delete, modify, rename, deprecate
        })
      });

      const result = await response.json();
      console.log('Simulation result:', result);

      if (result.success) {
        // Show simulation results in a modal
        showSimulationResults(targetName, changeType, result, description);
      } else {
        showError(result.error || 'Simulation failed. The API may not support this target type.');
      }

    } catch (err) {
      console.error('Simulation error:', err);
      showError(`Simulation failed: ${err.message}`);
    }

    // Restore the original table
    if (state.cachedClusters) {
      renderGroupedImpactTable(state.currentContext?.impact?.items || [], state.cachedClusters);
    }
  };
```


---
### Edit #64
**Line:** 34628
**Timestamp:** 2026-01-12T21:46:52.990Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  // Global function for simulation button
  window.runSimulation = async function() {
    const changeType = document.getElementById('simChangeType')?.value || 'modify';
    const description = document.getElementById('simDescription')?.value || '';

    // Close modal
    document.getElementById('simulateChangeModal')?.remove();

    // Get target from state or current context
    const target = state.selectedTarget || state.currentContext?.target;
    const targetName = target?.targetName || target?.displayLabel || state.currentContext?.raw?.result?.data?.target || '';

    console.log('Running simulation:', { changeType, targetName, target, orgId: state.orgId });

    if (!targetName) {
      alert('No target selected. Please run an analysis first.');
      return;
    }

    if (!state.orgId) {
      alert('No organization selected.');
      return;
    }

    // Show loading in table
    const tbody = document.getElementById('impactTableBody');
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4"><div class="spinner-border text-warning" role="status"></div><br><strong class="text-warning">Running ${changeType.toUpperCase()} Simulation on ${targetName}...</strong></td></tr>`;
    }

    try {
      // Use the hypothetical API for simulation (better results)
      const response = await fetch('/api/graph/hypothetical', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          orgId: state.orgId,
          field: targetName,
          action: changeType  // delete, modify, rename, deprecate
        })
      });

      const result = await response.json();
      console.log('Simulation result:', result);

      if (result.success) {
        // Show simulation results in a modal
        showSimulationResults(targetName, changeType, result, description);
      } else {
        showError(result.error || 'Simulation failed. The API may no...[TRUNCATED]
```

#### NEW STRING:
```javascript
  // Global function for simulation button
  window.runSimulation = async function() {
    const changeType = document.getElementById('simChangeType')?.value || 'modify';
    const description = document.getElementById('simDescription')?.value || '';

    // Close modal
    document.getElementById('simulateChangeModal')?.remove();

    // Get target from state or current context
    const target = state.selectedTarget || state.currentContext?.target;
    const targetName = target?.targetName || target?.displayLabel || state.currentContext?.raw?.result?.data?.target || '';

    console.log('Running simulation:', { changeType, targetName, target, orgId: state.orgId });

    if (!targetName) {
      alert('No target selected. Please run an analysis first.');
      return;
    }

    if (!state.orgId) {
      alert('No organization selected.');
      return;
    }

    // Check if this is a field (Object.Field format) or an object
    const isField = targetName.includes('.');

    // Show loading in table
    const tbody = document.getElementById('impactTableBody');
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4"><div class="spinner-border text-warning" role="status"></div><br><strong class="text-warning">Running ${changeType.toUpperCase()} Simulation on ${targetName}...</strong></td></tr>`;
    }

    try {
      let result;

      if (isField) {
        // Use the hypothetical API for fields (detailed willBreak/willLoseDisplay)
        const response = await fetch('/api/graph/hypothetical', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orgId: state.orgId,
            field: targetName,
            action: changeType
          })
        });
        result = await response.json();
      } else {
        // For objects, use the change-impact analyze with changeType
        const nodeKey = targetName;
        const targetNodeId = `org_${state.orgId}_objects/${nodeKey}`;

        const response = await fetch('/api/capabilities/change-impact/analyze', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            orgId: state.orgId,
            target: targetName,
            targetName: targetName,
            targetNodeId: targetNodeId,
            targetNodeKey: nodeKey,
            targetType: 'Object',
            changeType: changeType,
            maxDepth: state.selectedDepth || 2,
            displayLabel: targetName
          })
        });
        const payload = await response.json();

        if (payload.success) {
          // Convert to simulation result format
          const ctx = payload.context;
          const clusters = ctx.raw?.result?.data?.inboundClusters || [];
          const totalImpacted = clusters.reduce((sum, c) => sum + c.count, 0);

          // Build simulation-style result from change-impact data
          result = {
            success: true,
            riskLevel: totalImpacted > 100 ? 'CRITICAL' : totalImpacted > 50 ? 'HIGH' : totalImpacted > 10 ? 'MEDIUM' : 'LOW',
            recommendation: `${changeType.toUpperCase()} on ${targetName} will affect ${totalImpacted} dependencies. ${changeType === 'delete' ? 'Deletion is not recommended.' : 'Review all dependencies before proceeding.'}`,
            summary: {
              willBreak: clusters.filter(c => c.risk === 'high').reduce((s, c) => s + c.count, 0),
              willLoseDisplay: clusters.filter(c => c.type === 'Layout' || c.type === 'Report').reduce((s, c) => s + c.count, 0),
              totalImpacted: totalImpacted
            },
            impact: {
              willBreak: clusters.filter(c => c.risk === 'high').flatMap(c => (c.topItems || []).map(i => ({ type: c.type, name: i.name }))),
              willLoseDisplay: clusters.filter(c => c.type === 'Layout' || c.type === 'Report').flatMap(c => (c.topItems || []).map(i => ({ type: c.type, name: i.name })))
            }
          };
        } else {
          result = { success: false, error: payload.error };
        }
      }

      console.log('Simulation result:', result);

      if (result.success) {
        // Show simulation results in a modal
        showSimulationResults(targetName, changeType, result, description);
      } else {
        showError(result.error || 'Simulation failed. The API may not support this target type.');
      }

    } catch (err) {
      console.error('Simulation error:', err);
      showError(`Simulation failed: ${err.message}`);
    }

    // Restore the original table
    if (state.cachedClusters) {
      renderGroupedImpactTable(state.currentContext?.impact?.items || [], state.cachedClusters);
    }
  };
```


---
### Edit #65
**Line:** 34645
**Timestamp:** 2026-01-12T22:09:01.389Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  /**
   * Open simulate change modal
   */
  function openSimulateChangeModal() {
    if (!state.currentContext && !state.selectedTarget) {
      alert('Select a target first.');
      return;
    }

    const targetName = state.selectedTarget?.targetName || state.currentContext?.target?.targetName || 'Unknown';

    const modal = document.createElement('div');
    modal.id = 'simulateChangeModal';
    modal.style.cssText = `
      position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
      background: rgba(0,0,0,0.6); z-index: 10000;
      display: flex; align-items: center; justify-content: center;
    `;

    modal.innerHTML = `
      <div style="background: white; border-radius: 16px; width: 90%; max-width: 600px; max-height: 80vh; overflow: hidden; box-shadow: 0 25px 50px rgba(0,0,0,0.25);">
        <div style="padding: 20px 24px; background: linear-gradient(135deg, #4f46e5, #7c3aed); color: white;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <h4 style="margin: 0;"><i class="bi bi-play-circle me-2"></i>Simulate Change</h4>
            <button onclick="document.getElementById('simulateChangeModal').remove()" style="background: rgba(255,255,255,0.2); border: none; color: white; width: 32px; height: 32px; border-radius: 8px; cursor: pointer; font-size: 1.2rem;">&times;</button>
          </div>
          <p style="margin: 8px 0 0; opacity: 0.9; font-size: 0.9rem;">Preview the impact of changes before making them</p>
        </div>
        <div style="padding: 24px;">
          <div style="margin-bottom: 20px;">
            <label style="display: block; font-weight: 600; margin-bottom: 8px;">Target</label>
            <input type="text" value="${targetName}" readonly style="width: 100%; padding: 10px 12px; border: 1px solid #e5e7eb; border-radius: 8px; background: #f9fafb;">
          </div>
          <div style="margin-bottom: 20px;">
            <label style="display: block; font-weight: 600; ...[TRUNCATED]
```

#### NEW STRING:
```javascript
  /**
   * Open simulate change modal - with two modes:
   * 1. Structural Mode (Object-level): blast radius, patterns, not field-precise
   * 2. Cause/Effect Mode (Field-level): precise, deterministic
   */
  function openSimulateChangeModal() {
    if (!state.currentContext && !state.selectedTarget) {
      alert('Select a target first.');
      return;
    }

    const target = state.selectedTarget || state.currentContext?.target;
    const targetName = target?.targetName || target?.displayLabel || state.currentContext?.raw?.result?.data?.target || 'Unknown';
    const isField = targetName.includes('.');
    const objectName = isField ? targetName.split('.')[0] : targetName;

    // Get fields for this object from cached clusters (if available)
    const fieldCluster = (state.cachedClusters?.inbound || []).find(c => c.type === 'Field');
    const objectFields = fieldCluster?.topItems?.map(i => i.name) || [];

    const modal = document.createElement('div');
    modal.id = 'simulateChangeModal';
    modal.style.cssText = `
      position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
      background: rgba(0,0,0,0.6); z-index: 10000;
      display: flex; align-items: center; justify-content: center;
    `;

    // Build field selector if at object level
    const fieldSelectorHtml = !isField ? `
      <div style="margin-bottom: 20px;">
        <label style="display: block; font-weight: 600; margin-bottom: 8px;">Simulation Mode</label>
        <div style="display: flex; gap: 8px; margin-bottom: 12px;">
          <button type="button" class="sim-mode-btn active" data-mode="structural" style="flex: 1; padding: 10px; border: 2px solid #4f46e5; background: rgba(79,70,229,0.1); border-radius: 8px; cursor: pointer; font-weight: 500;">
            <i class="bi bi-diagram-3 me-1"></i>Structural<br>
            <small style="font-weight: normal; opacity: 0.7;">Object-level blast radius</small>
          </button>
          <button type="button" class="sim-mode-btn" data-mode="precise" style="flex: 1; padding: 10px; border: 2px solid #e5e7eb; background: white; border-radius: 8px; cursor: pointer; font-weight: 500;">
            <i class="bi bi-crosshair me-1"></i>Precise<br>
            <small style="font-weight: normal; opacity: 0.7;">Field-level cause/effect</small>
          </button>
        </div>
        <div id="fieldSelectorContainer" style="display: none;">
          <label style="display: block; font-weight: 600; margin-bottom: 8px;">Select Field</label>
          <input type="text" id="simFieldInput" placeholder="Enter field name (e.g., ${objectName}.Status)"
            style="width: 100%; padding: 10px 12px; border: 1px solid #e5e7eb; border-radius: 8px;"
            list="simFieldList">
          <datalist id="simFieldList">
            ${objectFields.map(f => `<option value="${objectName}.${f}">`).join('')}
          </datalist>
          <small style="color: #6b7280;">Type Object.Field or select from suggestions</small>
        </div>
      </div>
    ` : '';

    const modeInfoHtml = !isField ? `
      <div id="structuralModeInfo" style="background: #f0f9ff; border: 1px solid #0ea5e9; border-radius: 8px; padding: 12px; margin-bottom: 20px;">
        <div style="display: flex; gap: 8px; align-items: start;">
          <i class="bi bi-info-circle-fill" style="color: #0ea5e9;"></i>
          <div style="font-size: 0.9rem;">
            <strong>Structural Mode</strong><br>
            Shows blast radius at object level. For precise cause→effect analysis, switch to Precise mode and select a specific field.
          </div>
        </div>
      </div>
      <div id="preciseModeInfo" style="display: none; background: #f0fdf4; border: 1px solid #22c55e; border-radius: 8px; padding: 12px; margin-bottom: 20px;">
        <div style="display: flex; gap: 8px; align-items: start;">
          <i class="bi bi-check-circle-fill" style="color: #22c55e;"></i>
          <div style="font-size: 0.9rem;">
            <strong>Precise Mode</strong><br>
            Field-level simulation shows exact cause→effect: what will break, what will lose display, with deterministic accuracy.
          </div>
        </div>
      </div>
    ` : `
      <div style="background: #f0fdf4; border: 1px solid #22c55e; border-radius: 8px; padding: 12px; margin-bottom: 20px;">
        <div style="display: flex; gap: 8px; align-items: start;">
          <i class="bi bi-check-circle-fill" style="color: #22c55e;"></i>
          <div style="font-size: 0.9rem;">
            <strong>Field-Level Simulation</strong><br>
            Precise cause→effect analysis for <code>${targetName}</code>
          </div>
        </div>
      </div>
    `;

    modal.innerHTML = `
      <div style="background: white; border-radius: 16px; width: 90%; max-width: 600px; max-height: 85vh; overflow: hidden; box-shadow: 0 25px 50px rgba(0,0,0,0.25);">
        <div style="padding: 20px 24px; background: linear-gradient(135deg, #4f46e5, #7c3aed); color: white;">
   ...[TRUNCATED]
```


---
### Edit #66
**Line:** 34649
**Timestamp:** 2026-01-12T22:09:22.586Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  // Global function for simulation button
  window.runSimulation = async function() {
    const changeType = document.getElementById('simChangeType')?.value || 'modify';
    const description = document.getElementById('simDescription')?.value || '';

    // Close modal
    document.getElementById('simulateChangeModal')?.remove();

    // Get target from state or current context
    const target = state.selectedTarget || state.currentContext?.target;
    const targetName = target?.targetName || target?.displayLabel || state.currentContext?.raw?.result?.data?.target || '';

    console.log('Running simulation:', { changeType, targetName, target, orgId: state.orgId });
```

#### NEW STRING:
```javascript
  // Global function for simulation button
  window.runSimulation = async function() {
    const changeType = document.getElementById('simChangeType')?.value || 'modify';
    const description = document.getElementById('simDescription')?.value || '';

    // Check if precise mode is selected (object-level only)
    const preciseBtn = document.querySelector('.sim-mode-btn[data-mode="precise"].active');
    const isPreciseMode = !!preciseBtn;
    const fieldInput = document.getElementById('simFieldInput')?.value?.trim();

    // Get target - use field input if in precise mode
    const target = state.selectedTarget || state.currentContext?.target;
    let targetName = target?.targetName || target?.displayLabel || state.currentContext?.raw?.result?.data?.target || '';

    // In precise mode, use the field input
    if (isPreciseMode && fieldInput) {
      targetName = fieldInput;
    } else if (isPreciseMode && !fieldInput) {
      alert('Please enter a field name for precise simulation (e.g., Lead.Status)');
      return;
    }

    // Close modal
    document.getElementById('simulateChangeModal')?.remove();

    console.log('Running simulation:', { changeType, targetName, isPreciseMode, orgId: state.orgId });
```


---
### Edit #67
**Line:** 34781
**Timestamp:** 2026-01-13T00:08:23.357Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
    // Build lose display list
    let loseDisplayHtml = '';
    if (result.impact?.willLoseDisplay?.length > 0) {
      loseDisplayHtml = `
        <div class="mb-3">
          <h6 class="text-warning"><i class="bi bi-eye-slash me-1"></i>Will Lose Display (${result.impact.willLoseDisplay.length})</h6>
          <div style="max-height: 150px; overflow-y: auto;">
            ${result.impact.willLoseDisplay.slice(0, 10).map(item =>
              `<div class="d-flex align-items-center gap-2 py-1 border-bottom">
                <span class="badge bg-warning text-dark">${item.type}</span>
                <span>${item.name}</span>
              </div>`
            ).join('')}
            ${result.impact.willLoseDisplay.length > 10 ? `<div class="text-muted small py-1">...and ${result.impact.willLoseDisplay.length - 10} more</div>` : ''}
          </div>
        </div>
      `;
    }
```

#### NEW STRING:
```javascript
    // Build lose display list (API returns willLoseData, normalize to willLoseDisplay)
    const willLoseDisplay = result.impact?.willLoseDisplay || result.impact?.willLoseData || [];
    let loseDisplayHtml = '';
    if (willLoseDisplay.length > 0) {
      loseDisplayHtml = `
        <div class="mb-3">
          <h6 class="text-warning"><i class="bi bi-eye-slash me-1"></i>Will Lose Display (${willLoseDisplay.length})</h6>
          <div style="max-height: 150px; overflow-y: auto;">
            ${willLoseDisplay.slice(0, 10).map(item =>
              `<div class="d-flex align-items-center gap-2 py-1 border-bottom">
                <span class="badge bg-warning text-dark">${item.type}</span>
                <span>${item.name}</span>
              </div>`
            ).join('')}
            ${willLoseDisplay.length > 10 ? `<div class="text-muted small py-1">...and ${willLoseDisplay.length - 10} more</div>` : ''}
          </div>
        </div>
      `;
    }
```


---
### Edit #68
**Line:** 34912
**Timestamp:** 2026-01-13T00:23:48.867Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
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
```

#### NEW STRING:
```javascript
  function wireActions() {
    document.getElementById('exportReportBtn')?.addEventListener('click', exportReport);
    document.getElementById('shareContextBtn')?.addEventListener('click', shareContext);
    document.getElementById('btnExportSummary')?.addEventListener('click', exportReport);
    document.getElementById('btnShareImpact')?.addEventListener('click', shareContext);
    document.getElementById('btnGenerateReport')?.addEventListener('click', generateHtmlReport);
    document.getElementById('btnSimulateChange')?.addEventListener('click', openSimulateChangeModal);
    document.getElementById('explainImpactBtn')?.addEventListener('click', () => {
      document.getElementById('summaryKeyPoints')?.scrollIntoView({ behavior: 'smooth' });
    });
    document.getElementById('generateSummaryBtn')?.addEventListener('click', exportReport);
    document.getElementById('warmGraphBtn')?.addEventListener('click', () => alert('Graph exploration wiring TBD.'));
    document.getElementById('openGraphBtn')?.addEventListener('click', () => alert('Graph exploration wiring TBD.'));
  }
```


---
### Edit #69
**Line:** 34915
**Timestamp:** 2026-01-13T00:25:46.203Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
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
```

#### NEW STRING:
```javascript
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

  /**
   * Generate a formatted HTML report for download/print
   */
  function generateHtmlReport() {
    if (!state.currentContext) {
      alert('Run change impact analysis first.');
      return;
    }

    const ctx = state.currentContext || {};
    const targetName = ctx.target?.targetName || ctx.target?.displayLabel || 'Unknown Target';
    const timestamp = new Date().toLocaleString();

    // Parse findings from keyPoints
    let findings = [];
    const keyPoints = ctx.summary?.keyPoints || [];
    const severityPattern = /^\[?(CRITICAL|HIGH|MEDIUM|LOW)\]?\s*(.+)$/i;
    keyPoints.forEach(point => {
      const match = point.match(severityPattern);
      if (match) {
        findings.push({ severity: match[1].toUpperCase(), message: match[2].trim() });
      }
    });

    // Build findings HTML
    let findingsHtml = findings.length ? findings.map(f =>
      `<div class="finding ${f.severity.toLowerCase()}"><span class="badge">${f.severity}</span> ${f.message}</div>`
    ).join('') : '<p>No critical findings detected.</p>';

    // Build recommendations HTML
    const recommendations = ctx.summary?.recommendations || [];
    let recsHtml = recommendations.length
      ? '<ol>' + recommendations.map(r => `<li>${r}</li>`).join('') + '</ol>'
      : '<p>No recommendations generated.</p>';

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Change Impact Report - ${targetName}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 900px; margin: 0 auto; padding: 40px 20px; color: #1f2937; line-height: 1.6; }
    h1 { color: #111827; border-bottom: 3px solid #4f46e5; padding-bottom: 12px; }
    h2 { color: #374151; margin-top: 32px; }
    .meta { color: #6b7280; font-size: 0.9rem; margin-bottom: 24px; }
    .summary-cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin: 24px 0; }
    .card { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; text-align: center; }
    .card .value { font-size: 2rem; font-weight: 700; color: #111827; }
    .card .label { font-size: 0.8rem; color: #6b7280; text-transform: uppercase; }
    .finding { padding: 12px 16px; margin: 8px 0; border-radius: 8px; border-left: 4px solid; }
    .finding.critical { background: #fef2f2; border-color: #dc2626; }
    .finding.high { background: #fffbeb; border-color: #f59e0b; }
    .finding.medium { background: #ecfeff; border-color: #06b6d4; }
    .finding.low { background: #f8fafc; border-color: #64748b; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 700; margin-right: 8px; color: white; }
    .finding.critical .badge { background: #dc2626; }
    .finding.high .badge { background: #f59e0b; color: #111; }
    .finding.medium .badge { background: #06b6d4; }
    .finding.low .badge { background: #64748b; }
    ol { padding-left: 20px; }
    li { margin: 8px 0; }
    .footer { margin-top: 48px; padding-top: 24px; border-top: 1px solid #e5e7eb; color: #9ca3af; font-size: 0.85rem; text-align: center; }
    @media print { body { padding: 20px; } .summary-cards { grid-template-columns: repeat(2, 1fr); } }
  </style>
</head>
<body>
  <h1>Change Impact Report</h1>
  <div class="meta">
    <strong>Target:</strong> ${targetName} &nbsp;|&nbsp;
    <strong>Generated:</strong> ${timestamp} &nbsp;|&nbsp;
    <strong>Org:</strong> ${state.orgId || 'Unknown'}
  </div>

  <div class="summary-cards">
    <div class="card">
      <div class="value">${ctx.blastRadius?.score ? Math.round(ctx.blastRadius.score * 100) + '%' : '-'}</div>
      <div class="label">Blast Radius</div>
    </div>
    <div class="card">
      <div class="value">${ctx.summary?.stats?.totalImpacted || 0}</div>
      <div class="label">Total Impacted</div>
    </div>
    <div class="card">
      <div class="value">${findings.filter(f => f.severity === 'CRITICAL' || f.severity === 'HIGH').length}</div>
      <div class="label">High Risk</div>
    </div>
    <div class="card">
      <div class="value">${recommendations.length}</div>
      <div class="label">Recommendations</div>
    </div>
  </div>

  <h2>Key Findings</h2>
  ${findingsHtml}

  <h2>Recommendations</h2>
  ${recsHtml}

  <div class="footer">
    Generated by MetaIntelligence Change Impact Analysis<br>
    This report is based on static metadata analysis and should be validated in a sandbox environment.
  </div>
</body>
</html>`;

    // Download as HTML file
    const bl...[TRUNCATED]
```


---
### Edit #70
**Line:** 34973
**Timestamp:** 2026-01-13T00:51:56.554Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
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

    if (target.targetNodeId) {
      body.targetNodeId = target.targetNodeId;
    } else if (target.targetCollection && target.targetNodeKey) {
      body.targetCollection = target.targetCollection;
      body.targetNodeKey = target.targetNodeKey;
    }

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
```

#### NEW STRING:
```javascript
  async function runImpactAnalysis(target, depth = 2) {
    if (!state.orgId) {
      showError('Please select an organization first.');
      return;
    }

    showLoading();
    state.selectedTarget = target;
    state.selectedDepth = depth;

    const sessionState = window.SessionObjective?.getState();
    const computedNodeKey = target.nodeKey || target.details?.id || target.targetId;
    const computedNodeId =
      target.nodeId ||
      target.details?._id ||
      (target.details?.collection && computedNodeKey
        ? `org_${state.orgId}_${target.details.collection}/${computedNodeKey}`
        : null);

    const body = {
      orgId: state.orgId,
      targetId: target.targetId,
      targetType: target.targetType,
      targetName: target.targetName,
      displayLabel: target.displayLabel,
      objectName: target.objectName,
      metadataType: target.metadataType,
      targetNodeId: computedNodeId,
      targetNodeKey: computedNodeKey,
      targetCollection: target.details?.collection || null,
      target: target.targetName || target.displayLabel,
      scope: sessionState?.scope,
      maxDepth: depth,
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
```


---
### Edit #71
**Line:** 34982
**Timestamp:** 2026-01-13T00:52:31.798Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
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

    if (target.targetNodeId) {
      body.targetNodeId = target.targetNodeId;
    } else if (target.targetCollection && target.targetNodeKey) {
      body.targetCollection = target.targetCollection;
      body.targetNodeKey = target.targetNodeKey;
    }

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
```

#### NEW STRING:
```javascript
  async function runImpactAnalysis(target, depth = 2) {
    if (!state.orgId) {
      showError('Please select an organization first.');
      return;
    }

    showLoading();
    state.selectedTarget = target;
    state.selectedDepth = depth;

    const sessionState = window.SessionObjective?.getState();

    // Compute targetNodeId from target details
    const computedNodeKey = target.nodeKey || target.details?.id || target.targetId || target.targetName;
    const computedNodeId =
      target.nodeId ||
      target.details?._id ||
      target.targetNodeId ||
      (target.details?.collection && computedNodeKey
        ? `org_${state.orgId}_${target.details.collection}/${computedNodeKey}`
        : `org_${state.orgId}_objects/${computedNodeKey}`);

    const body = {
      orgId: state.orgId,
      targetId: target.targetId,
      targetType: target.targetType,
      targetName: target.targetName,
      displayLabel: target.displayLabel,
      objectName: target.objectName,
      metadataType: target.metadataType,
      targetNodeId: computedNodeId,
      targetNodeKey: computedNodeKey,
      targetCollection: target.details?.collection || 'objects',
      target: target.targetName || target.displayLabel,
      scope: sessionState?.scope,
      maxDepth: depth,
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
```


---
### Edit #72
**Line:** 34989
**Timestamp:** 2026-01-13T00:53:01.578Z
**File:** C:\Users\jsmcd\MCP\Servient\public\js\change-impact.js

#### OLD STRING:
```javascript
  const state = {
    orgId: null,
    targets: [],
    typeaheadVisible: false,
    currentContext: null,
    targetSearchAbort: null,
  };
```

#### NEW STRING:
```javascript
  const state = {
    orgId: null,
    targets: [],
    typeaheadVisible: false,
    currentContext: null,
    targetSearchAbort: null,
    selectedTarget: null,
    selectedDepth: 2,
    cachedClusters: null,
  };
```

