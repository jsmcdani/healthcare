/**
 * Metadata Impact Agent - Frontend Client
 *
 * Connects to GitHub Impact Agent REST API for metadata change analysis
 */

const METADATA_API_URL = '/api/github-impact';

// Session state
let metadataSessionId = null;
let metadataAgentOrgId = null;

/**
 * Load org from registry - respects URL params and sessionStorage
 */
async function loadMetadataAgentOrg() {
  if (metadataAgentOrgId) return metadataAgentOrgId;
  try {
    // PRIORITY: URL param > sessionStorage > API default
    const urlParams = new URLSearchParams(window.location.search);
    const urlOrgId = urlParams.get('orgId');
    const savedOrgId = sessionStorage.getItem('selectedOrgId');

    if (urlOrgId) {
      metadataAgentOrgId = urlOrgId;
      return metadataAgentOrgId;
    }

    if (savedOrgId) {
      metadataAgentOrgId = savedOrgId;
      return metadataAgentOrgId;
    }

    const response = await fetch('/api/org/context');
    const data = await response.json();
    if (data.success && data.data?.orgId) {
      metadataAgentOrgId = data.data.orgId;
    }
  } catch (error) {
    console.error('Failed to load org for metadata agent:', error);
  }
  return metadataAgentOrgId;
}

/**
 * Get current org ID
 */
function getMetadataAgentOrgId() {
  return metadataAgentOrgId || window.currentOrgId;
}

/**
 * Initialize metadata tab
 */
async function initMetadataTab() {
  console.log('🔍 Initializing Metadata Impact Agent...');

  // Load org from registry
  await loadMetadataAgentOrg();

  // Add enter key listener to query input
  const queryInput = document.getElementById('metadata-query-input');
  if (queryInput) {
    queryInput.addEventListener('keypress', (e) => {
      if (e.key === 'Enter') {
        queryMetadataAgent();
      }
    });
  }

  // Check agent health
  checkMetadataAgentHealth();
}

/**
 * Check if metadata agent is running
 */
async function checkMetadataAgentHealth() {
  try {
    const response = await fetch(`${METADATA_API_URL}/health`);
    const health = await response.json();

    if (health.status === 'healthy') {
      updateMetadataBadge('✓', 'success');
      console.log('✅ Metadata Agent connected', health);
    } else {
      updateMetadataBadge('!', 'warning');
    }
  } catch (error) {
    updateMetadataBadge('×', 'error');
    console.warn('⚠️ Metadata Agent not running:', error.message);
  }
}

/**
 * Update metadata badge in nav
 */
function updateMetadataBadge(text, status) {
  const badge = document.getElementById('metadata-badge');
  if (badge) {
    badge.textContent = text;
    badge.className = `tab-badge metadata-${status}`;
  }
}

/**
 * Set query input value (from example buttons)
 */
function setMetadataQuery(query) {
  const input = document.getElementById('metadata-query-input');
  if (input) {
    input.value = query;
    input.focus();
  }
}

/**
 * Query the metadata agent with natural language
 */
async function queryMetadataAgent() {
  const input = document.getElementById('metadata-query-input');
  const query = input?.value?.trim();

  if (!query) {
    return;
  }

  const statusDiv = document.getElementById('metadata-query-status');
  const resultsDiv = document.getElementById('metadata-results');

  // Show loading
  statusDiv.innerHTML = `
    <div class="query-loading">
      <div class="spinner"></div>
      <span>Analyzing with AI...</span>
    </div>
  `;

  try {
    const response = await fetch(`${METADATA_API_URL}/query`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        query,
        context: {
          customer: 'cscsw',
          org: getMetadataAgentOrgId(),
          sessionId: metadataSessionId
        }
      })
    });

    const result = await response.json();

    if (result.success) {
      // Store session ID for continuity
      metadataSessionId = result.sessionId;

      // Show success status
      statusDiv.innerHTML = `
        <div class="query-success">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M13.5 2.5l-8 8-4-4L0 8l5.5 5.5L15 4z"/>
          </svg>
          <span>Analysis complete (${result.responseTime}ms)</span>
        </div>
      `;

      // Display results
      displayMetadataResults(result, query);

      // Clear input
      input.value = '';

    } else {
      throw new Error(result.error || 'Query failed');
    }

  } catch (error) {
    console.error('❌ Query failed:', error);
    statusDiv.innerHTML = `
      <div class="query-error">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
          <path d="M8 0a8 8 0 1 0 0 16A8 8 0 0 0 8 0zm1 12H7V7h2v5zm0-6H7V4h2v2z"/>
        </svg>
        <span>Error: ${error.message}</span>
      </div>
    `;
  }
}

/**
 * Display metadata query results
 */
function displayMetadataResults(result, query) {
  const resultsDiv = document.getElementById('metadata-results');

  let html = `
    <div class="result-card">
      <div class="result-header">
        <h4>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor">
            <path d="M10 0C4.48 0 0 4.48 0 10s4.48 10 10 10 10-4.48 10-10S15.52 0 10 0zm1 15H9v-2h2v2zm0-4H9V5h2v6z"/>
          </svg>
          Analysis: ${escapeHtml(query)}
        </h4>
        <span class="result-timestamp">${new Date().toLocaleTimeString()}</span>
      </div>
      <div class="result-body">
  `;

  // Show reasoning
  if (result.reasoning) {
    html += `
      <div class="result-section">
        <h5>AI Analysis</h5>
        <div class="reasoning-text">${formatMarkdown(result.reasoning)}</div>
      </div>
    `;
  }

  // Show data results
  if (result.result && result.result.length > 0) {
    html += `
      <div class="result-section">
        <h5>Data</h5>
        <div class="data-results">
    `;

    for (const item of result.result) {
      if (item.result) {
        html += formatToolResult(item.result);
      }
    }

    html += `
        </div>
      </div>
    `;
  }

  html += `
      </div>
    </div>
  `;

  resultsDiv.innerHTML = html;
}

/**
 * Format tool result data
 */
function formatToolResult(toolResult) {
  let html = '';

  // Handle different result types
  if (toolResult.changes) {
    // Recent changes
    html += `
      <div class="tool-result">
        <h6>Recent Changes (${toolResult.count})</h6>
        <div class="changes-list">
    `;

    for (const change of toolResult.changes.slice(0, 10)) {
      const riskClass = getRiskClass(change);
      html += `
        <div class="change-item ${riskClass}">
          <div class="change-header">
            <span class="change-type">${change.changeType}</span>
            <span class="metadata-type">${change.metadataType}</span>
          </div>
          <div class="change-name">${escapeHtml(change.objectName)}</div>
          <div class="change-date">${new Date(change.detectedAt).toLocaleString()}</div>
        </div>
      `;
    }

    html += `
        </div>
      </div>
    `;
  }

  if (toolResult.blastRadius) {
    // Blast radius
    const br = toolResult.blastRadius;
    html += `
      <div class="tool-result">
        <h6>Blast Radius: ${escapeHtml(br.origin)}</h6>
        <div class="blast-stats">
          <div class="blast-stat">
            <span class="stat-label">Direct Impacts</span>
            <span class="stat-value">${br.directImpacts}</span>
          </div>
          <div class="blast-stat">
            <span class="stat-label">Transitive Impacts</span>
            <span class="stat-value">${br.transitiveImpacts}</span>
          </div>
          <div class="blast-stat">
            <span class="stat-label">Total Components</span>
            <span class="stat-value">${br.totalImpacts}</span>
          </div>
        </div>
        ${br.affectedComponents && br.affectedComponents.length > 0 ? `
          <div class="affected-components">
            <h6>Affected Components</h6>
            ${br.affectedComponents.slice(0, 10).map(comp => `
              <div class="component-item">
                <span class="component-type">${comp.type}</span>
                <span class="component-name">${escapeHtml(comp.component)}</span>
                <span class="component-depth">Depth: ${comp.depth}</span>
              </div>
            `).join('')}
          </div>
        ` : ''}
      </div>
    `;
  }

  if (toolResult.riskScore) {
    // Risk score
    const rs = toolResult.riskScore;
    const riskClass = rs.level.toLowerCase();
    html += `
      <div class="tool-result">
        <h6>Risk Assessment</h6>
        <div class="risk-score ${riskClass}">
          <div class="risk-level">${rs.level}</div>
          <div class="risk-value">${rs.score}/10</div>
        </div>
        ${rs.breakdown ? `
          <div class="risk-breakdown">
            <div>Base Score: ${rs.breakdown.baseScore}</div>
            <div>Amplifications: +${rs.breakdown.amplifications}</div>
          </div>
        ` : ''}
      </div>
    `;
  }

  if (toolResult.remediation) {
    // Remediation
    const rem = toolResult.remediation;
    html += `
      <div class="tool-result">
        <h6>Remediation Recommendations</h6>
        <div class="remediation-list">
    `;

    for (const rec of rem.recommendations) {
      const priorityClass = rec.priority.toLowerCase();
      html += `
        <div class="remediation-item ${priorityClass}">
          <div class="remediation-header">
            <span class="remediation-priority">${rec.priority}</span>
            ${rec.automationAvailable ? '<span class="automation-badge">⚡ Automated</span>' : ''}
          </div>
          <div class="remediation-desc">${escapeHtml(rec.description)}</div>
          ${rec.automationAvailable ? `
            <button class="remediation-btn" onclick="executeRemediation('${rec.action}')">
              Execute ${rec.action.replace(/_/g, ' ')}
            </button>
          ` : ''}
        </div>
      `;
    }

    html += `
        </div>
      </div>
    `;
  }

  if (toolResult.snapshot) {
    // Snapshot info
    const snap = toolResult.snapshot;
    html += `
      <div class="tool-result">
        <h6>Snapshot: ${snap.customer}/${snap.org} (${snap.date})</h6>
        <div class="snapshot-details">
          <div>Files: ${snap.fileCount}</div>
          <div>Path: ${escapeHtml(snap.path)}</div>
        </div>
      </div>
    `;
  }

  if (toolResult.comparison) {
    // Snapshot comparison
    const comp = toolResult.comparison;
    html += `
      <div class="tool-result">
        <h6>Snapshot Comparison: ${comp.from} → ${comp.to}</h6>
        <div class="comparison-summary">
          <div class="total-changes">Total Changes: ${comp.totalChanges}</div>
          ${comp.summary.map(s => `
            <div class="change-stat">
              <span>${s.changeType}:</span>
              <span>${s.count}</span>
            </div>
          `).join('')}
        </div>
      </div>
    `;
  }

  // Fallback: show raw JSON
  if (!html) {
    html = `
      <div class="tool-result">
        <pre class="json-result">${JSON.stringify(toolResult, null, 2)}</pre>
      </div>
    `;
  }

  return html;
}

/**
 * Get risk class for a change
 */
function getRiskClass(change) {
  if (change.changeType === 'Removed') return 'risk-critical';
  if (change.changeType === 'TypeChanged') return 'risk-high';
  if (change.changeType === 'Modified') return 'risk-medium';
  return 'risk-low';
}

/**
 * Load recent changes
 */
async function loadRecentChanges() {
  const grid = document.getElementById('recent-changes-grid');

  grid.innerHTML = `
    <div class="loading-state">
      <div class="spinner"></div>
      <p>Loading recent changes...</p>
    </div>
  `;

  try {
    const orgId = getMetadataAgentOrgId();
    const response = await fetch(`${METADATA_API_URL}/changes/${orgId}?hoursAgo=24`);
    const result = await response.json();

    if (result.success && result.changes && result.changes.length > 0) {
      let html = '';

      for (const change of result.changes.slice(0, 20)) {
        const riskClass = getRiskClass(change);
        html += `
          <div class="change-card ${riskClass}">
            <div class="change-badge">${change.changeType}</div>
            <div class="change-info">
              <h4>${escapeHtml(change.objectName)}</h4>
              <p class="change-meta">
                <span class="meta-type">${change.metadataType}</span>
                <span class="meta-date">${new Date(change.detectedAt).toLocaleString()}</span>
              </p>
            </div>
            <button class="analyze-btn" onclick="analyzeChange('${change._key}')">
              Analyze Impact
            </button>
          </div>
        `;
      }

      grid.innerHTML = html;
      updateMetadataBadge(result.count, 'info');

    } else {
      grid.innerHTML = `
        <div class="empty-state">
          <svg width="48" height="48" viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2">
            <circle cx="24" cy="24" r="20"/>
            <path d="M24 16v12M24 32h.01"/>
          </svg>
          <h4>No Recent Changes</h4>
          <p>No metadata changes detected in the last 24 hours</p>
        </div>
      `;
      updateMetadataBadge('0', 'success');
    }

  } catch (error) {
    console.error('❌ Failed to load changes:', error);
    grid.innerHTML = `
      <div class="error-state">
        <p>Failed to load changes: ${error.message}</p>
        <button onclick="loadRecentChanges()">Retry</button>
      </div>
    `;
  }
}

/**
 * Analyze a specific change
 */
function analyzeChange(changeId) {
  const query = `Show me the impact analysis and blast radius for change ${changeId}`;
  setMetadataQuery(query);
  queryMetadataAgent();
}

/**
 * Fetch snapshot info
 */
async function fetchSnapshot(customer, org) {
  const query = `Show me the latest snapshot for ${customer} ${org}`;
  setMetadataQuery(query);
  queryMetadataAgent();
}

/**
 * Execute remediation action
 */
async function executeRemediation(action) {
  if (!confirm(`Execute remediation action: ${action.replace(/_/g, ' ')}?`)) {
    return;
  }

  console.log(`🔧 Executing remediation: ${action}`);
  alert(`Remediation automation not yet implemented for: ${action}`);
}

/**
 * Format markdown-like text
 */
function formatMarkdown(text) {
  return escapeHtml(text)
    .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
    .replace(/\*(.*?)\*/g, '<em>$1</em>')
    .replace(/`(.*?)`/g, '<code>$1</code>')
    .replace(/\n/g, '<br>');
}

/**
 * Escape HTML
 */
function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

// Initialize when tab is activated
document.addEventListener('DOMContentLoaded', () => {
  // Check if we're on metadata tab
  const metadataTab = document.querySelector('[data-tab="metadata"]');
  if (metadataTab) {
    metadataTab.addEventListener('click', () => {
      initMetadataTab();
      loadRecentChanges();
    });
  }

  // Check agent health on load
  setTimeout(checkMetadataAgentHealth, 1000);
});
