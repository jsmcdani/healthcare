/**
 * IR Plan Transformation Viewer - Client-Side Logic
 *
 * Fetches and displays all stages of the workflow-to-flow transformation pipeline:
 * - Input: Original Workflow Rule JSON
 * - Stage 1: IR Plan JSON (LLM structured output)
 * - Stage 2: Validated IR Plan (after FlowPlanValidator)
 * - Stage 3: Flow XML (final output)
 * - Comparison: Side-by-side view with bypass result (if available)
 */

class IRPlanViewer {
  constructor() {
    this.currentOrgId = null;
    this.currentWorkflowId = null;
    this.stagesData = null;
    this.authToken = null;
    this.adminOrgId = null;

    // DOM elements
    this.orgSelect = document.getElementById('orgSelect');
    this.workflowSelect = document.getElementById('workflowSelect');
    this.loadBtn = document.getElementById('loadBtn');
    this.metadataPanel = document.getElementById('metadataPanel');
    this.tabsContainer = document.getElementById('tabsContainer');
    this.emptyState = document.getElementById('emptyState');
    this.errorContainer = document.getElementById('errorContainer');

    // Tab content containers
    this.tabContents = {
      input: document.getElementById('input'),
      stage1: document.getElementById('stage1'),
      stage2: document.getElementById('stage2'),
      stage3: document.getElementById('stage3'),
      comparison: document.getElementById('comparison')
    };

    this.initializeEventListeners();
  }

  initializeEventListeners() {
    // Organization selector
    this.orgSelect.addEventListener('change', () => {
      this.currentOrgId = this.orgSelect.value;
      if (this.currentOrgId) {
        this.loadWorkflows();
      } else {
        this.workflowSelect.disabled = true;
        this.loadBtn.disabled = true;
      }
    });

    // Workflow selector
    this.workflowSelect.addEventListener('change', () => {
      this.currentWorkflowId = this.workflowSelect.value;
      this.loadBtn.disabled = !this.currentWorkflowId;
    });

    // Load button
    this.loadBtn.addEventListener('click', () => {
      if (this.currentOrgId && this.currentWorkflowId) {
        this.loadTransformationStages();
      }
    });

    // Tab switching
    document.querySelectorAll('.tab').forEach(tab => {
      tab.addEventListener('click', () => {
        this.switchTab(tab.dataset.tab);
      });
    });

    // Authenticate and load orgs
    this.initialize();
  }

  async initialize() {
    try {
      await this.authenticate();
      await this.loadOrganizations();
    } catch (error) {
      this.showError(`Initialization failed: ${error.message}`);
    }
  }

  async authenticate() {
    try {
      // Skip authentication in DEV (localhost)
      const isDev = window.location.hostname === 'localhost' ||
                    window.location.hostname === '127.0.0.1' ||
                    window.location.hostname === '0.0.0.0';

      if (isDev) {
        console.log('DEV mode: Skipping authentication');
        this.authToken = null;
        // Load org from registry instead of hardcoding
        await this.loadDefaultOrg();
        return;
      }

      this.showLoading('Authenticating...');

      // Login with default admin credentials (PROD only)
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          username: 'admin@servient.com',
          password: 'admin123'
        })
      });

      const data = await response.json();

      if (!response.ok || !data.token) {
        throw new Error('Authentication failed');
      }

      this.authToken = data.token;

      // Decode JWT to extract org_id (payload is base64 encoded)
      const payload = JSON.parse(atob(data.token.split('.')[1]));
      this.adminOrgId = payload.org_id;

      this.hideLoading();

    } catch (error) {
      this.hideLoading();
      throw new Error(`Authentication failed: ${error.message}`);
    }
  }

  async loadDefaultOrg() {
    try {
      // PRIORITY: URL param > sessionStorage > API default
      const urlParams = new URLSearchParams(window.location.search);
      const urlOrgId = urlParams.get('orgId');
      const savedOrgId = sessionStorage.getItem('selectedOrgId');

      if (urlOrgId) {
        this.adminOrgId = urlOrgId;
        return;
      }

      if (savedOrgId) {
        this.adminOrgId = savedOrgId;
        return;
      }

      const response = await fetch('/api/org/context');
      const data = await response.json();
      if (data.success && data.data?.orgId) {
        this.adminOrgId = data.data.orgId;
      }
    } catch (error) {
      console.error('Failed to load default org:', error);
    }
  }

  // Helper to build headers with optional auth
  getHeaders(orgId = null) {
    const headers = {
      'X-Org-Id': orgId || this.adminOrgId
    };
    if (this.authToken) {
      headers['Authorization'] = `Bearer ${this.authToken}`;
    }
    return headers;
  }

  async loadOrganizations() {
    try {
      this.showLoading('Loading organizations...');

      // Fetch real orgs from org registry API
      const response = await fetch('/api/admin/orgs', {
        headers: this.getHeaders()
      });
      const data = await response.json();

      // Handle empty orgs - use org from JWT
      let orgs = [];
      if (!data.success || !data.data || data.data.length === 0) {
        // No orgs in registry yet - use org from JWT token
        orgs = [{
          orgId: this.adminOrgId,
          name: 'CSCSW FULL (OAuth)',
          organizationName: 'CSCSW FULL'
        }];
      } else {
        orgs = data.data.map(org => ({
          orgId: org.orgId,
          name: org.name,
          organizationName: org.name
        }));
      }

      // Populate org dropdown with REAL orgs
      this.orgSelect.innerHTML = '<option value="">Select Organization...</option>';

      orgs.forEach(org => {
        const option = document.createElement('option');
        option.value = org.orgId;
        option.textContent = `${org.organizationName} (${org.orgId})`;
        this.orgSelect.appendChild(option);
      });

      // Auto-select first org and load its workflows
      if (orgs.length > 0) {
        this.orgSelect.value = orgs[0].orgId;
        this.currentOrgId = orgs[0].orgId;
        this.loadWorkflows();
      }

      this.hideLoading();
      this.hideError();

    } catch (error) {
      this.hideLoading();
      this.showError(`Failed to load organizations: ${error.message}`);
      console.error('Error loading organizations:', error);
    }
  }

  async loadWorkflows() {
    try {
      this.showLoading('Loading workflows...');
      this.workflowSelect.disabled = true;
      this.loadBtn.disabled = true;

      const response = await fetch(`/api/ir-plan-viewer/orgs/${this.currentOrgId}/workflows`, {
        headers: this.getHeaders(this.currentOrgId)
      });
      const data = await response.json();

      if (!data.success) {
        throw new Error(data.error || 'Failed to load workflows');
      }

      // Populate workflow dropdown
      this.workflowSelect.innerHTML = '<option value="">Select a workflow...</option>';

      if (data.workflows && data.workflows.length > 0) {
        data.workflows.forEach(workflow => {
          const option = document.createElement('option');
          option.value = workflow.workflowId;

          // Format: "Workflow Name (Object) - 5 actions"
          const label = `${workflow.workflowName} (${workflow.objectApiName}) - ${workflow.actionCount} actions`;
          option.textContent = label;

          // Add success/failure indicator
          if (workflow.successful) {
            option.textContent += ' ✓';
          } else if (workflow.validationPassed) {
            option.textContent += ' ⚠';
          }

          this.workflowSelect.appendChild(option);
        });

        this.workflowSelect.disabled = false;
        this.hideError();
      } else {
        this.showError('No workflows with IR Plans found for this organization. Run transformation tests first.');
      }

      this.hideLoading();

    } catch (error) {
      this.hideLoading();
      this.showError(`Failed to load workflows: ${error.message}`);
      console.error('Error loading workflows:', error);
    }
  }

  async loadTransformationStages() {
    try {
      this.showLoading('Loading transformation stages...');

      const response = await fetch(
        `/api/ir-plan-viewer/orgs/${this.currentOrgId}/workflows/${this.currentWorkflowId}/stages`,
        {
          headers: this.getHeaders(this.currentOrgId)
        }
      );
      const data = await response.json();

      if (!data.success) {
        throw new Error(data.error || 'Failed to load transformation stages');
      }

      this.stagesData = data.stages;

      // Hide empty state, show content
      this.emptyState.style.display = 'none';
      this.tabsContainer.style.display = 'block';

      // Render all stages
      this.renderMetadataPanel();
      this.renderInputStage();
      this.renderStage1();
      this.renderStage2();
      this.renderStage3();
      this.renderComparison();

      this.hideLoading();
      this.hideError();

    } catch (error) {
      this.hideLoading();
      this.showError(`Failed to load transformation stages: ${error.message}`);
      console.error('Error loading stages:', error);
    }
  }

  renderMetadataPanel() {
    const meta = this.stagesData.metadata;

    const html = `
      <div class="metadata-grid">
        <div class="metadata-item">
          <div class="metadata-label">Workflow Name</div>
          <div class="metadata-value">${meta.workflowName}</div>
        </div>
        <div class="metadata-item">
          <div class="metadata-label">Object</div>
          <div class="metadata-value">${meta.objectApiName}</div>
        </div>
        <div class="metadata-item">
          <div class="metadata-label">Trigger Type</div>
          <div class="metadata-value">${meta.triggerType}</div>
        </div>
        <div class="metadata-item">
          <div class="metadata-label">Transformation Method</div>
          <div class="metadata-value">${meta.transformationMethod}</div>
        </div>
        <div class="metadata-item">
          <div class="metadata-label">Response Time</div>
          <div class="metadata-value">${meta.responseTime ? `${meta.responseTime}ms` : 'N/A'}</div>
        </div>
        <div class="metadata-item">
          <div class="metadata-label">Tokens Used</div>
          <div class="metadata-value">${meta.tokensUsed || 'N/A'}</div>
        </div>
        <div class="metadata-item">
          <div class="metadata-label">Model</div>
          <div class="metadata-value">${meta.model || 'N/A'}</div>
        </div>
        <div class="metadata-item">
          <div class="metadata-label">Validation Status</div>
          <div class="metadata-value ${this.stagesData.stage2_validation.summary.valid ? 'success' : 'error'}">
            ${this.stagesData.stage2_validation.summary.valid ? '✓ Valid' : '✗ Invalid'}
          </div>
        </div>
        <div class="metadata-item">
          <div class="metadata-label">Deployment Status</div>
          <div class="metadata-value ${this.stagesData.deploymentStatus.successful ? 'success' : this.stagesData.deploymentStatus.attempted ? 'error' : 'warning'}">
            ${this.stagesData.deploymentStatus.successful ? '✓ Deployed' : this.stagesData.deploymentStatus.attempted ? '✗ Failed' : '⏸ Not Deployed'}
          </div>
        </div>
        <div class="metadata-item">
          <div class="metadata-label">Created At</div>
          <div class="metadata-value">${new Date(meta.createdAt).toLocaleString()}</div>
        </div>
      </div>
    `;

    this.metadataPanel.innerHTML = html;
    this.metadataPanel.style.display = 'block';
  }

  renderInputStage() {
    const input = this.stagesData.stage0_input;

    const html = `
      <div class="stage-panel">
        <div class="stage-header">
          <div class="stage-title">${input.stageName}</div>
          <div class="stage-description">${input.description}</div>
        </div>
        <div class="stage-body">
          ${input.note ? `<div class="badge warning" style="margin-bottom: 15px;">⚠️ ${input.note}</div>` : ''}
          <div class="code-block">
            <pre>${this.formatJSON(input.data)}</pre>
          </div>
          <div class="stats-row">
            <div class="stat-box">
              <div class="stat-label">Action Count</div>
              <div class="stat-value">${input.data.actionCount || 0}</div>
            </div>
            <div class="stat-box">
              <div class="stat-label">Time Triggers</div>
              <div class="stat-value">${input.data.hasTimeTriggers ? 'Yes' : 'No'}</div>
            </div>
            <div class="stat-box">
              <div class="stat-label">Consolidated Updates</div>
              <div class="stat-value">${input.data.hasConsolidatedUpdates ? 'Yes' : 'No'}</div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.tabContents.input.innerHTML = html;
  }

  renderStage1() {
    const stage1 = this.stagesData.stage1_irPlan;

    const html = `
      <div class="stage-panel">
        <div class="stage-header">
          <div class="stage-title">${stage1.stageName}</div>
          <div class="stage-description">${stage1.description}</div>
        </div>
        <div class="stage-body">
          <div class="stats-row">
            <div class="stat-box">
              <div class="stat-label">Nodes</div>
              <div class="stat-value">${stage1.stats.nodeCount}</div>
            </div>
            <div class="stat-box">
              <div class="stat-label">Connectors</div>
              <div class="stat-value">${stage1.stats.connectorCount}</div>
            </div>
            <div class="stat-box">
              <div class="stat-label">Variables</div>
              <div class="stat-value">${stage1.stats.variableCount}</div>
            </div>
            <div class="stat-box">
              <div class="stat-label">Scheduled Paths</div>
              <div class="stat-value">${stage1.stats.scheduledPathCount}</div>
            </div>
            <div class="stat-box">
              <div class="stat-label">Decision Log Entries</div>
              <div class="stat-value">${stage1.stats.decisionLogEntries}</div>
            </div>
          </div>
          <div class="code-block" style="margin-top: 20px;">
            <pre>${this.formatJSON(stage1.data)}</pre>
          </div>
        </div>
      </div>
    `;

    this.tabContents.stage1.innerHTML = html;
  }

  renderStage2() {
    const stage2 = this.stagesData.stage2_validation;

    const validationSummary = stage2.summary;
    const checklist = stage2.data.checklist || {};
    const violations = stage2.data.validationResult?.violations || [];
    const patches = stage2.data.validationResult?.patches || [];

    let checklistHTML = '';
    if (Object.keys(checklist).length > 0) {
      checklistHTML = '<h3 style="margin: 20px 0 10px 0;">Validation Checklist</h3><div class="stats-row">';
      for (const [key, value] of Object.entries(checklist)) {
        const statusClass = value ? 'success' : 'error';
        const icon = value ? '✓' : '✗';
        checklistHTML += `
          <div class="stat-box">
            <div class="stat-label">${key.replace(/_/g, ' ')}</div>
            <div class="stat-value" style="color: ${value ? '#3fb950' : '#f85149'};">${icon} ${value ? 'Pass' : 'Fail'}</div>
          </div>
        `;
      }
      checklistHTML += '</div>';
    }

    let violationsHTML = '';
    if (violations.length > 0) {
      violationsHTML = '<h3 style="margin: 20px 0 10px 0;">Violations Detected</h3>';
      violations.forEach((v, i) => {
        violationsHTML += `
          <div class="badge error" style="display: block; margin-bottom: 10px;">
            <strong>${i + 1}. [${v.type}]</strong> ${v.message}
            ${v.node ? `<br><small>Node: ${v.node}</small>` : ''}
          </div>
        `;
      });
    }

    let patchesHTML = '';
    if (patches.length > 0) {
      patchesHTML = '<h3 style="margin: 20px 0 10px 0;">Auto-Corrections Applied</h3>';
      patches.forEach((p, i) => {
        patchesHTML += `
          <div class="badge success" style="display: block; margin-bottom: 10px;">
            <strong>${i + 1}.</strong> ${p.description || 'Patch applied'}
          </div>
        `;
      });
    }

    const html = `
      <div class="stage-panel">
        <div class="stage-header">
          <div class="stage-title">${stage2.stageName}</div>
          <div class="stage-description">${stage2.description}</div>
        </div>
        <div class="stage-body">
          <div class="stats-row">
            <div class="stat-box">
              <div class="stat-label">Valid</div>
              <div class="stat-value" style="color: ${validationSummary.valid ? '#3fb950' : '#f85149'};">
                ${validationSummary.valid ? '✓ Yes' : '✗ No'}
              </div>
            </div>
            <div class="stat-box">
              <div class="stat-label">Violations</div>
              <div class="stat-value">${validationSummary.violationCount}</div>
            </div>
            <div class="stat-box">
              <div class="stat-label">Patches Applied</div>
              <div class="stat-value">${validationSummary.patchesApplied}</div>
            </div>
            <div class="stat-box">
              <div class="stat-label">Requires LLM Correction</div>
              <div class="stat-value" style="color: ${validationSummary.requiresLLMCorrection ? '#d29922' : '#3fb950'};">
                ${validationSummary.requiresLLMCorrection ? 'Yes' : 'No'}
              </div>
            </div>
          </div>

          ${checklistHTML}
          ${violationsHTML}
          ${patchesHTML}

          <h3 style="margin: 20px 0 10px 0;">Full Validation Result</h3>
          <div class="code-block">
            <pre>${this.formatJSON(stage2.data.validationResult)}</pre>
          </div>
        </div>
      </div>
    `;

    this.tabContents.stage2.innerHTML = html;
  }

  renderStage3() {
    const stage3 = this.stagesData.stage3_xml;

    const html = `
      <div class="stage-panel">
        <div class="stage-header">
          <div class="stage-title">${stage3.stageName}</div>
          <div class="stage-description">${stage3.description}</div>
        </div>
        <div class="stage-body">
          <div class="stats-row">
            <div class="stat-box">
              <div class="stat-label">Flow API Name</div>
              <div class="stat-value">${stage3.stats.flowApiName || 'N/A'}</div>
            </div>
            <div class="stat-box">
              <div class="stat-label">XML Length</div>
              <div class="stat-value">${stage3.stats.xmlLength.toLocaleString()} chars</div>
            </div>
          </div>
          <div class="code-block" style="margin-top: 20px;">
            <pre>${this.escapeXML(stage3.data || '')}</pre>
          </div>
        </div>
      </div>
    `;

    this.tabContents.stage3.innerHTML = html;
  }

  renderComparison() {
    const comparison = this.stagesData.comparison;

    if (!comparison.available) {
      this.tabContents.comparison.innerHTML = `
        <div class="empty-state">
          <div class="empty-state-icon">⚖️</div>
          <h3>No Comparison Data Available</h3>
          <p>Bypass transformation result not available for this workflow</p>
        </div>
      `;
      return;
    }

    const stage3XML = this.stagesData.stage3_xml.data || '';
    const bypassXML = comparison.bypassXml || '';

    const html = `
      <div class="stage-panel">
        <div class="stage-header">
          <div class="stage-title">Comparison: IR Plan vs Bypass</div>
          <div class="stage-description">Side-by-side comparison of 3-stage pipeline output vs direct LLM bypass</div>
        </div>
        <div class="stage-body">
          <div class="stats-row">
            <div class="stat-box">
              <div class="stat-label">Bypass Method</div>
              <div class="stat-value">${comparison.bypassMethod}</div>
            </div>
            <div class="stat-box">
              <div class="stat-label">Bypass Tokens</div>
              <div class="stat-value">${comparison.bypassTokens || 'N/A'}</div>
            </div>
            <div class="stat-box">
              <div class="stat-label">Bypass Response Time</div>
              <div class="stat-value">${comparison.bypassResponseTime ? `${comparison.bypassResponseTime}ms` : 'N/A'}</div>
            </div>
          </div>

          ${comparison.analysis ? `
            <h3 style="margin: 20px 0 10px 0;">Analysis</h3>
            <div class="code-block">
              <pre>${this.formatJSON(comparison.analysis)}</pre>
            </div>
          ` : ''}

          <h3 style="margin: 20px 0 10px 0;">XML Comparison</h3>
          <div class="comparison-view">
            <div class="comparison-panel">
              <div class="comparison-header">🧠 3-Stage Pipeline (IR Plan)</div>
              <div class="comparison-body">
                <div class="code-block">
                  <pre>${this.escapeXML(stage3XML)}</pre>
                </div>
              </div>
            </div>
            <div class="comparison-panel">
              <div class="comparison-header">⚡ Direct Bypass</div>
              <div class="comparison-body">
                <div class="code-block">
                  <pre>${this.escapeXML(bypassXML)}</pre>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;

    this.tabContents.comparison.innerHTML = html;
  }

  switchTab(tabName) {
    // Update tab active state
    document.querySelectorAll('.tab').forEach(tab => {
      tab.classList.toggle('active', tab.dataset.tab === tabName);
    });

    // Update content active state
    Object.keys(this.tabContents).forEach(key => {
      this.tabContents[key].classList.toggle('active', key === tabName);
    });
  }

  formatJSON(obj) {
    return JSON.stringify(obj, null, 2);
  }

  escapeXML(xml) {
    return xml
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  showLoading(message) {
    this.emptyState.innerHTML = `
      <div class="loading">
        <div class="loading-spinner"></div>
        <p>${message}</p>
      </div>
    `;
    this.emptyState.style.display = 'block';
    this.tabsContainer.style.display = 'none';
    this.metadataPanel.style.display = 'none';
  }

  hideLoading() {
    // Only hide if showing loading state
    if (this.emptyState.querySelector('.loading')) {
      this.emptyState.style.display = 'none';
    }
  }

  showError(message) {
    this.errorContainer.innerHTML = `
      <div class="error">
        <strong>Error:</strong> ${message}
      </div>
    `;
  }

  hideError() {
    this.errorContainer.innerHTML = '';
  }
}

// Initialize viewer on page load
document.addEventListener('DOMContentLoaded', () => {
  new IRPlanViewer();
});
