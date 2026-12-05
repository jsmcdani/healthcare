import { Component } from '../core/Component.js';

export class LabelMismatch extends Component {
  constructor(container, services) {
    super(container, services);

    this.data = null;
    this.loading = false;
    this.detailsModal = null;
  }

  async onMount() {
    // Initialize Bootstrap modal for details
    const modalEl = this.$('#fieldDetailsModal');
    if (modalEl && window.bootstrap) {
      this.detailsModal = new bootstrap.Modal(modalEl);
    }
  }

  onUnmount() {
    if (this.detailsModal) {
      this.detailsModal.dispose();
      this.detailsModal = null;
    }
  }

  async rerender() {
    if (!this.mounted) {
      return;
    }

    if (this.detailsModal) {
      this.detailsModal.dispose();
      this.detailsModal = null;
    }

    await super.rerender();

    const modalEl = this.$('#fieldDetailsModal');
    if (modalEl && window.bootstrap) {
      this.detailsModal = new bootstrap.Modal(modalEl);
    }
  }

  render() {
    return `
      ${this.renderHeader()}
      ${this.renderLoading()}
      ${this.renderSummaryCards()}
      ${this.renderResults()}
      ${this.renderActions()}
      ${this.renderDetailsModal()}
    `;
  }

  renderHeader() {
    return `
      <div class="row mb-4">
        <div class="col-12">
          <h2><i class="bi bi-tags"></i> Label Mismatch Analysis</h2>
          <p class="text-muted">Haven Layer impact analysis for field label mismatches</p>
        </div>
      </div>
    `;
  }

  renderLoading() {
    if (!this.loading) return '';

    return `
      <div class="row">
        <div class="col-12 text-center py-5">
          <div class="spinner-border text-primary" role="status">
            <span class="visually-hidden">Loading...</span>
          </div>
          <p class="mt-2">Analyzing label mismatches...</p>
        </div>
      </div>
    `;
  }

  renderSummaryCards() {
    if (!this.data || this.loading) return '';

    const totalMismatches = this.data.mismatchCount || 0;
    const totalDeps = this.data.totalDependencies || 0;
    const criticalFields = this.data.criticalFields || 0;
    const avgRisk = this.data.avgRiskScore || 0;

    return `
      <div class="row mb-4">
        <div class="col-md-3">
          <div class="card bg-danger text-white">
            <div class="card-body text-center">
              <i class="bi bi-exclamation-triangle fs-1"></i>
              <h3 class="mt-2">${totalMismatches}</h3>
              <p class="mb-0">Total Mismatches</p>
            </div>
          </div>
        </div>
        <div class="col-md-3">
          <div class="card bg-warning text-dark">
            <div class="card-body text-center">
              <i class="bi bi-diagram-3 fs-1"></i>
              <h3 class="mt-2">${totalDeps}</h3>
              <p class="mb-0">Total Dependencies</p>
            </div>
          </div>
        </div>
        <div class="col-md-3">
          <div class="card bg-info text-white">
            <div class="card-body text-center">
              <i class="bi bi-exclamation-octagon fs-1"></i>
              <h3 class="mt-2">${criticalFields}</h3>
              <p class="mb-0">Critical Fields</p>
            </div>
          </div>
        </div>
        <div class="col-md-3">
          <div class="card bg-success text-white">
            <div class="card-body text-center">
              <i class="bi bi-speedometer2 fs-1"></i>
              <h3 class="mt-2">${avgRisk}</h3>
              <p class="mb-0">Avg Risk Score</p>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  renderResults() {
    if (!this.data || this.loading) return '';

    const findings = this.data.prioritizedFindings || [];

    const rows = findings.length > 0
      ? findings.slice(0, 50).map((finding, index) => {
          const depCount = finding.dependencyCount || 0;
          const formulaCount = finding.usageBreakdown?.formulas?.length || 0;
          const riskScore = finding.riskScore || 0;
          const action = finding.recommendation?.action || 'DOCUMENT';

          const riskBadge = riskScore >= 7
            ? `<span class="badge bg-danger">${riskScore}</span>`
            : riskScore >= 4
            ? `<span class="badge bg-warning">${riskScore}</span>`
            : `<span class="badge bg-success">${riskScore}</span>`;

          const actionBadge = action === 'FIX_LABEL'
            ? '<span class="badge bg-primary">Fix Label</span>'
            : action === 'FIX_API'
            ? '<span class="badge bg-danger">Fix API</span>'
            : '<span class="badge bg-secondary">Document</span>';

          return `
            <tr style="cursor: pointer;" class="label-row" data-index="${index}">
              <td><code>${this.escapeHtml(finding.apiName)}</code> <i class="bi bi-chevron-right text-muted"></i></td>
              <td>${this.escapeHtml(finding.label)}</td>
              <td><span class="badge bg-info">${depCount}</span></td>
              <td><span class="badge bg-primary">${formulaCount}</span></td>
              <td>${riskBadge}</td>
              <td>${actionBadge}</td>
            </tr>
          `;
        }).join('')
      : '<tr><td colspan="6" class="text-center text-muted">No label mismatches found</td></tr>';

    return `
      <div class="row mt-4">
        <div class="col-12">
          <div class="card">
            <div class="card-header bg-primary text-white">
              <h5><i class="bi bi-lightning-charge-fill"></i> Haven Layer Impact Analysis</h5>
              <small>Zero-latency dependency tracking • Sub-second response times</small>
            </div>
            <div class="card-body">
              <div class="table-responsive">
                <table class="table table-striped">
                  <thead>
                    <tr>
                      <th>Field API Name</th>
                      <th>Label</th>
                      <th>Dependencies</th>
                      <th>Formula Refs</th>
                      <th>Risk Score</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${rows}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  renderActions() {
    if (!this.data && !this.loading) {
      return `
        <div class="row mt-3">
          <div class="col-12">
            <button class="btn btn-primary" id="analyzeLabelBtn">
              <i class="bi bi-search"></i> Analyze Labels
            </button>
          </div>
        </div>
      `;
    }

    if (this.data) {
      return `
        <div class="row mt-3">
          <div class="col-12">
            <button class="btn btn-primary" id="analyzeLabelBtn">
              <i class="bi bi-search"></i> Analyze Labels
            </button>
            <button class="btn btn-secondary ms-2" id="exportLabelBtn">
              <i class="bi bi-download"></i> Export Results
            </button>
          </div>
        </div>
      `;
    }

    return '';
  }

  renderDetailsModal() {
    return `
      <div class="modal fade" id="fieldDetailsModal" tabindex="-1">
        <div class="modal-dialog modal-lg">
          <div class="modal-content">
            <div class="modal-header bg-primary text-white">
              <h5 class="modal-title"><i class="bi bi-lightning-charge-fill"></i> Field Details</h5>
              <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
            </div>
            <div class="modal-body" id="fieldDetailsBody">
              <!-- Content populated when modal is shown -->
            </div>
            <div class="modal-footer">
              <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Close</button>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  attachEventListeners() {
    const analyzeBtn = this.$('#analyzeLabelBtn');
    if (analyzeBtn) {
      this.addEventListener(analyzeBtn, 'click', () => this.handleAnalyze());
    }

    const exportBtn = this.$('#exportLabelBtn');
    if (exportBtn) {
      this.addEventListener(exportBtn, 'click', () => this.handleExport());
    }

    const rows = this.$$('.label-row');
    rows.forEach(row => {
      this.addEventListener(row, 'click', () => {
        const index = parseInt(row.dataset.index);
        this.showFieldDetails(index);
      });
      this.addEventListener(row, 'mouseover', () => {
        row.style.backgroundColor = '#f8f9fa';
      });
      this.addEventListener(row, 'mouseout', () => {
        row.style.backgroundColor = '';
      });
    });
  }

  async handleAnalyze() {
    if (this.loading) {
      console.log('Analysis already in progress');
      return;
    }

    this.loading = true;
    this.data = null;
    await this.rerender();

    try {
      const result = await this.api.post('/metadata/label-mismatches/analyze-impact', {
        orgId: this.auth.getOrgId(),
        objectApiName: 'Account'
      });

      if (result.success) {
        this.data = result.data;
      } else {
        alert('Failed to analyze labels: ' + (result.error || 'Unknown error'));
      }
    } catch (error) {
      console.error('Label analysis failed:', error);
      alert('Error analyzing labels: ' + error.message);
    } finally {
      this.loading = false;
      await this.rerender();
    }
  }

  async handleExport() {
    try {
      const response = await fetch('/api/label-mismatches/analyze', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Org-Id': this.auth.getOrgId()
        },
        body: JSON.stringify({
          includeAllObjects: true,
          format: 'csv'
        })
      });

      if (response.ok) {
        const blob = await response.blob();
        const url = window.URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `label-mismatches-${new Date().toISOString().split('T')[0]}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        window.URL.revokeObjectURL(url);
      } else {
        alert('Failed to export results');
      }
    } catch (error) {
      console.error('Export failed:', error);
      alert('Error exporting results: ' + error.message);
    }
  }

  showFieldDetails(index) {
    const finding = this.data?.prioritizedFindings?.[index];
    if (!finding) return;

    const depCount = finding.dependencyCount || 0;
    const formulas = finding.usageBreakdown?.formulas || [];
    const recommendation = finding.recommendation || {};

    const formulaSection = formulas.length > 0
      ? `
        <h6 class="mt-4">Formula Dependencies (${formulas.length})</h6>
        <div style="max-height: 300px; overflow-y: auto;">
          <table class="table table-sm table-hover">
            <thead><tr><th>Dependent Field</th><th>Depth</th></tr></thead>
            <tbody>
              ${formulas.map(f => `
                <tr>
                  <td><code>${this.escapeHtml(f.qualifiedApiName)}</code></td>
                  <td><span class="badge bg-secondary">Depth ${f.depth}</span></td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      `
      : '<p class="text-muted">No formula dependencies</p>';

    const detailsHTML = `
      <h6>Field Information</h6>
      <table class="table table-sm">
        <tr><th>API Name:</th><td><code>${this.escapeHtml(finding.apiName)}</code></td></tr>
        <tr><th>Label:</th><td>${this.escapeHtml(finding.label)}</td></tr>
        <tr><th>Total Dependencies:</th><td><span class="badge bg-info">${depCount}</span></td></tr>
        <tr><th>Risk Score:</th><td>${finding.riskScore}/10</td></tr>
        <tr><th>Critical Usage:</th><td>${finding.criticalUsage ? 'Yes' : 'No'}</td></tr>
      </table>

      <h6 class="mt-4">AI Recommendation</h6>
      <div class="alert alert-info">
        <strong>Action:</strong> ${this.escapeHtml(recommendation.action || 'N/A')}<br>
        <strong>Reasoning:</strong> ${this.escapeHtml(recommendation.reasoning || 'N/A')}<br>
        <strong>Priority:</strong> ${recommendation.priority || 0}/10<br>
        <strong>Effort:</strong> ${recommendation.effort || 0} hour(s)<br>
        <strong>Business Impact:</strong> ${this.escapeHtml(recommendation.businessImpact || 'N/A')}
      </div>

      ${formulaSection}
    `;

    const modalBody = this.$('#fieldDetailsBody');
    if (modalBody) {
      modalBody.innerHTML = detailsHTML;
    }

    const modalTitle = this.$('#fieldDetailsModal .modal-title');
    if (modalTitle) {
      modalTitle.innerHTML = `<i class="bi bi-lightning-charge-fill"></i> ${this.escapeHtml(finding.apiName)}`;
    }

    if (this.detailsModal) {
      this.detailsModal.show();
    }
  }
}
