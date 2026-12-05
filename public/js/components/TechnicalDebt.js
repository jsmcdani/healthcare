import { Component } from '../core/Component.js';

export class TechnicalDebt extends Component {
  constructor(container, services) {
    super(container, services);

    this.template = null;
    this.data = {
      brittle: [],
      fieldSprawl: [],
      orphaned: [],
      complexFormulas: [],
      highCoupling: [],
      circularDeps: null
    };
    this.loading = false;
    this.havenAvailable = false;
    this.aiModal = null;
    this.aiLoading = false;
    this.aiRecommendations = null;
  }

  async init() {
    // Load template once
    const response = await fetch('/templates/TechnicalDebt.html');
    this.template = await response.text();

    await this.checkHavenStatus();
  }

  async mount() {
    // Inject template into container
    this.container.innerHTML = this.template;

    // Initialize modal
    const modalEl = this.container.querySelector('#aiRecommendationsModal');
    if (modalEl && window.bootstrap) {
      this.aiModal = new bootstrap.Modal(modalEl);
    }

    // Attach event listeners
    this.attachEventListeners();
  }

  unmount() {
    if (this.aiModal) {
      this.aiModal.dispose();
      this.aiModal = null;
    }
    this.removeEventListeners();
    this.container.innerHTML = '';
  }

  attachEventListeners() {
    const analyzeBtn = this.container.querySelector('#analyzeTechDebtBtn');
    if (analyzeBtn) {
      this.addEventListener(analyzeBtn, 'click', () => this.handleAnalyze());
    }
  }

  async checkHavenStatus() {
    try {
      const result = await this.api.getHavenStatus();
      this.havenAvailable = result.data?.havenLayerAvailable || false;
      this.updateHavenStatus();
    } catch (error) {
      console.error('Failed to check Haven status:', error);
      this.havenAvailable = false;
      this.updateHavenStatus();
    }
  }

  updateHavenStatus() {
    const statusEl = this.container.querySelector('#havenStatus');
    if (statusEl) {
      statusEl.innerHTML = this.havenAvailable
        ? '<span class="badge bg-success">✓ Haven Layer Available</span>'
        : '<span class="badge bg-warning">⚠ Haven Layer Not Available</span>';
    }
  }

  async handleAnalyze() {
    if (this.loading) return;

    this.loading = true;
    this.showLoading(true);
    this.hideSections();

    try {
      this.data = await this.api.analyzeTechnicalDebt();
      this.updateUI();
    } catch (error) {
      console.error('Technical debt analysis failed:', error);
      alert(`Failed to analyze technical debt: ${error.message}`);
    } finally {
      this.loading = false;
      this.showLoading(false);
    }
  }

  showLoading(show) {
    const loadingEl = this.container.querySelector('#loadingSection');
    if (loadingEl) {
      loadingEl.style.display = show ? 'block' : 'none';
    }
  }

  hideSections() {
    const sections = ['summary', 'brittle', 'complexFormula', 'highCoupling', 'fieldSprawl', 'orphaned'];
    sections.forEach(section => {
      const el = this.container.querySelector(`#${section}Section`);
      if (el) el.style.display = 'none';
    });
  }

  updateUI() {
    this.updateSummaryCards();
    this.updateBrittleTable();
    this.updateComplexFormulas();
    this.updateHighCoupling();
    this.updateFieldSprawl();
    this.updateOrphanedFields();
  }

  updateSummaryCards() {
    const summaryEl = this.container.querySelector('#summarySection');
    if (summaryEl) summaryEl.style.display = 'flex';

    this.setText('#brittleCount', this.data.brittle.length);
    this.setText('#fieldSprawlCount', this.data.fieldSprawl.length);
    this.setText('#complexFormulaCount', this.data.complexFormulas.length);
    this.setText('#highCouplingCount', this.data.highCoupling.length);
    this.setText('#orphanedCount', this.data.orphaned.length);
    this.setText('#overallScore', this.calculateOverallScore());
  }

  updateBrittleTable() {
    if (this.data.brittle.length === 0) return;

    const section = this.container.querySelector('#brittleSection');
    const badge = this.container.querySelector('#brittleBadge');
    const tbody = this.container.querySelector('#brittleTable');

    if (!tbody) return;

    section.style.display = 'block';
    badge.textContent = this.data.brittle.length;

    tbody.innerHTML = this.data.brittle.map((item, index) => `
      <tr>
        <td><code>${this.escapeHtml(item.component)}</code></td>
        <td><span class="badge bg-danger">${item.inboundCount}</span></td>
        <td><span class="badge bg-danger">${item.dependencyDepth}</span></td>
        <td>${item.totalDependencies}</td>
        <td><span class="badge bg-danger">${item.riskScore}</span></td>
        <td>
          <button class="btn btn-sm btn-outline-primary ai-advice-btn" data-index="${index}" data-category="brittle-component">
            <i class="bi bi-robot"></i> AI Advice
          </button>
        </td>
      </tr>
    `).join('');

    // Attach AI advice button listeners
    this.attachAIAdviceListeners();
  }

  updateComplexFormulas() {
    if (this.data.complexFormulas.length === 0) return;

    const section = this.container.querySelector('#complexFormulaSection');
    const badge = this.container.querySelector('#complexFormulaBadge');
    const tbody = this.container.querySelector('#complexFormulaTable');

    if (!tbody) return;

    section.style.display = 'block';
    badge.textContent = this.data.complexFormulas.length;

    tbody.innerHTML = this.data.complexFormulas.slice(0, 20).map((item, index) => `
      <tr>
        <td><code>${this.escapeHtml(item.component)}</code></td>
        <td><span class="badge ${item.dependencyDepth >= 7 ? 'bg-danger' : 'bg-warning'}">${item.dependencyDepth}</span></td>
        <td>${item.totalDependencies}</td>
        <td><span class="badge ${this.getRiskClass(item.riskScore)}">${item.riskScore.toFixed(1)}</span></td>
        <td>
          <button class="btn btn-sm btn-outline-primary ai-advice-btn" data-index="${index}" data-category="complex-formula">
            <i class="bi bi-robot"></i> AI Advice
          </button>
        </td>
      </tr>
    `).join('');

    this.attachAIAdviceListeners();
  }

  updateHighCoupling() {
    if (this.data.highCoupling.length === 0) return;

    const section = this.container.querySelector('#highCouplingSection');
    const badge = this.container.querySelector('#highCouplingBadge');
    const tbody = this.container.querySelector('#highCouplingTable');

    if (!tbody) return;

    section.style.display = 'block';
    badge.textContent = this.data.highCoupling.length;

    tbody.innerHTML = this.data.highCoupling.slice(0, 20).map((item, index) => `
      <tr>
        <td><code>${this.escapeHtml(item.component)}</code></td>
        <td>${item.inboundCount}</td>
        <td><span class="badge ${this.getRiskClass(item.riskScore)}">${item.riskScore.toFixed(1)}</span></td>
        <td>
          <button class="btn btn-sm btn-outline-primary ai-advice-btn" data-index="${index}" data-category="high-coupling">
            <i class="bi bi-robot"></i> AI Advice
          </button>
        </td>
      </tr>
    `).join('');

    this.attachAIAdviceListeners();
  }

  updateFieldSprawl() {
    if (this.data.fieldSprawl.length === 0) return;

    const section = this.container.querySelector('#fieldSprawlSection');
    const badge = this.container.querySelector('#fieldSprawlBadge');
    const tbody = this.container.querySelector('#fieldSprawlTable');

    if (!tbody) return;

    section.style.display = 'block';
    badge.textContent = this.data.fieldSprawl.length;

    tbody.innerHTML = this.data.fieldSprawl.slice(0, 15).map((item, index) => `
      <tr>
        <td><code>${this.escapeHtml(item.object)}</code></td>
        <td><span class="badge ${item.customFieldCount >= 200 ? 'bg-danger' : 'bg-warning'}">${item.customFieldCount}</span></td>
        <td>${item.formulaFieldCount}</td>
        <td>${item.regularFieldCount}</td>
        <td><span class="badge ${this.getRiskClass(item.riskScore)}">${item.riskScore.toFixed(1)}</span></td>
        <td>
          <button class="btn btn-sm btn-outline-primary ai-advice-btn" data-index="${index}" data-category="field-sprawl">
            <i class="bi bi-robot"></i> AI Advice
          </button>
        </td>
      </tr>
    `).join('');

    this.attachAIAdviceListeners();
  }

  updateOrphanedFields() {
    if (this.data.orphaned.length === 0) return;

    const section = this.container.querySelector('#orphanedSection');
    const badge = this.container.querySelector('#orphanedBadge');
    const tbody = this.container.querySelector('#orphanedTable');

    if (!tbody) return;

    section.style.display = 'block';
    badge.textContent = this.data.orphaned.length;

    tbody.innerHTML = this.data.orphaned.slice(0, 20).map((item, index) => `
      <tr>
        <td><code>${this.escapeHtml(item.component)}</code></td>
        <td><span class="badge bg-secondary">${item.riskScore}</span></td>
        <td>
          <button class="btn btn-sm btn-outline-primary ai-advice-btn" data-index="${index}" data-category="orphaned-field">
            <i class="bi bi-robot"></i> AI Advice
          </button>
        </td>
      </tr>
    `).join('');

    this.attachAIAdviceListeners();
  }

  attachAIAdviceListeners() {
    const buttons = this.container.querySelectorAll('.ai-advice-btn');
    buttons.forEach(btn => {
      // Remove existing listener if any
      const newBtn = btn.cloneNode(true);
      btn.parentNode.replaceChild(newBtn, btn);

      newBtn.addEventListener('click', (e) => this.handleAIAdvice(e));
    });
  }

  async handleAIAdvice(event) {
    const btn = event.currentTarget;
    const index = parseInt(btn.dataset.index);
    const category = btn.dataset.category;

    let item;
    if (category === 'brittle-component') {
      item = this.data.brittle[index];
    } else if (category === 'complex-formula') {
      item = this.data.complexFormulas[index];
    } else if (category === 'high-coupling') {
      item = this.data.highCoupling[index];
    } else if (category === 'field-sprawl') {
      item = this.data.fieldSprawl[index];
    } else if (category === 'orphaned-field') {
      item = this.data.orphaned[index];
    }

    if (!item) return;

    const debtItem = {
      component: item.component || item.object,
      category: category,
      componentType: item.componentType || 'field',
      severity: item.riskScore >= 8 ? 'critical' : item.riskScore >= 5 ? 'high' : 'medium',
      priority: 1,
      description: this.getDescription(item, category),
      metrics: {
        inboundCount: item.inboundCount,
        dependencyDepth: item.dependencyDepth,
        totalDependencies: item.totalDependencies,
        riskScore: item.riskScore,
        customFieldCount: item.customFieldCount
      },
      impact: `Changes to this component affect ${item.totalDependencies || item.inboundCount || 0} dependencies`,
      recommendation: this.getBasicRecommendation(category)
    };

    if (this.aiModal) {
      this.aiModal.show();
    }

    await this.loadAIRecommendations(debtItem);
  }

  async loadAIRecommendations(debtItem) {
    this.aiLoading = true;
    this.aiRecommendations = null;
    this.updateAIModalContent();

    try {
      const result = await this.api.getTechnicalDebtRecommendations(debtItem);

      if (!result.success) {
        throw new Error(result.error || 'Failed to get AI recommendations');
      }

      this.aiRecommendations = result.data;
    } catch (error) {
      console.error('Failed to get AI recommendations:', error);
      alert(`Failed to get AI recommendations: ${error.message}`);
    } finally {
      this.aiLoading = false;
      this.updateAIModalContent();
    }
  }

  updateAIModalContent() {
    const modalBody = this.container.querySelector('#aiModalBody');
    if (!modalBody) return;

    if (this.aiLoading) {
      modalBody.innerHTML = `
        <div class="text-center py-5">
          <div class="spinner-border text-primary"></div>
          <p class="mt-3">Analyzing and generating recommendations...</p>
        </div>
      `;
      return;
    }

    if (!this.aiRecommendations) {
      modalBody.innerHTML = '<p class="text-muted">No recommendations available</p>';
      return;
    }

    const rec = this.aiRecommendations;
    modalBody.innerHTML = `
      <!-- Component Info -->
      <div class="card mb-3">
        <div class="card-body">
          <h6 class="card-title">Component Details</h6>
          <p><strong>Component:</strong> <code>${this.escapeHtml(rec.debtItem?.component || 'Unknown')}</code></p>
          <p><strong>Category:</strong> <span class="badge bg-secondary">${this.escapeHtml(rec.debtItem?.category || 'Unknown')}</span></p>
          <p><strong>Severity:</strong> <span class="badge ${this.getSeverityClass(rec.debtItem?.severity)}">${this.escapeHtml((rec.debtItem?.severity || 'unknown').toUpperCase())}</span></p>
        </div>
      </div>

      <!-- Root Cause -->
      <div class="card mb-3">
        <div class="card-header bg-light">
          <h6 class="mb-0"><i class="bi bi-search"></i> Root Cause Analysis</h6>
        </div>
        <div class="card-body">
          <p>${this.escapeHtml(rec.rootCause || 'No root cause analysis available')}</p>
        </div>
      </div>

      <!-- Implementation Steps -->
      ${rec.steps && rec.steps.length > 0 ? `
        <div class="card mb-3">
          <div class="card-header bg-light">
            <h6 class="mb-0"><i class="bi bi-list-check"></i> Implementation Steps</h6>
          </div>
          <div class="card-body">
            ${rec.steps.map((step, index) => `
              <div class="card mb-2">
                <div class="card-header bg-light d-flex justify-content-between align-items-center">
                  <strong>Step ${step.order || index + 1}: ${this.escapeHtml(step.title)}</strong>
                  <span class="badge ${step.risk === 'high' ? 'bg-danger' : step.risk === 'medium' ? 'bg-warning' : 'bg-success'}">${this.escapeHtml(step.risk)} risk</span>
                </div>
                <div class="card-body">
                  <p>${this.escapeHtml(step.description)}</p>
                  ${step.specificActions && step.specificActions.length > 0 ? `
                    <p><strong>Actions:</strong></p>
                    <ul>
                      ${step.specificActions.map(action => `<li>${this.escapeHtml(action)}</li>`).join('')}
                    </ul>
                  ` : ''}
                </div>
              </div>
            `).join('')}
          </div>
        </div>
      ` : ''}
    `;
  }

  getDescription(item, category) {
    switch (category) {
      case 'brittle-component':
        return `High coupling (${item.inboundCount} refs) + complexity (depth ${item.dependencyDepth})`;
      case 'complex-formula':
        return `Formula has dependency depth of ${item.dependencyDepth} with ${item.totalDependencies} total dependencies`;
      case 'high-coupling':
        return `Component has ${item.inboundCount} inbound dependencies`;
      case 'field-sprawl':
        return `Object has ${item.customFieldCount} custom fields (${item.formulaFieldCount} formulas)`;
      case 'orphaned-field':
        return 'Field has zero automation references';
      default:
        return 'Technical debt item';
    }
  }

  getBasicRecommendation(category) {
    switch (category) {
      case 'brittle-component':
        return 'Reduce coupling and break down complexity';
      case 'complex-formula':
        return 'Break into intermediate fields or migrate to Flow/Apex';
      case 'high-coupling':
        return 'Reduce dependencies or add comprehensive test coverage';
      case 'field-sprawl':
        return 'Consider data model refactoring or using related objects';
      case 'orphaned-field':
        return 'Validate field is not used before deletion';
      default:
        return 'Review and refactor';
    }
  }

  calculateOverallScore() {
    const { brittle, fieldSprawl, orphaned, complexFormulas, highCoupling, circularDeps } = this.data;
    let score = 0;

    if (brittle.length) score += Math.min(20, brittle.length * 20);
    if (fieldSprawl.length) score += Math.min(15, (fieldSprawl.length / 10) * 15);
    if (complexFormulas.length) score += Math.min(20, (complexFormulas.length / 100) * 20);
    if (highCoupling.length) score += Math.min(15, (highCoupling.length / 50) * 15);
    if (orphaned.length) score += Math.min(10, (orphaned.length / 100) * 10);
    if (circularDeps?.totalCycles) score += Math.min(20, circularDeps.totalCycles * 10);

    return Math.round(score);
  }

  getRiskClass(score) {
    if (score >= 8) return 'bg-danger';
    if (score >= 5) return 'bg-warning';
    return 'bg-info';
  }

  getSeverityClass(severity) {
    if (severity === 'critical') return 'bg-danger';
    if (severity === 'high') return 'bg-warning';
    return 'bg-secondary';
  }

  setText(selector, value) {
    const el = this.container.querySelector(selector);
    if (el) el.textContent = value;
  }

  escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }
}
