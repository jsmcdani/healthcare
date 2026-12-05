// Technical Debt UI functionality for workflow dashboard

// NOTE: cachedOrgId and getOrgId() are defined in workflow-dashboard.html
// They are shared across all dashboard sections

// Check Haven Layer availability
async function checkHavenStatus() {
    try {
        const response = await fetch('/api/technical-debt/haven-status');
        const result = await response.json();

        const statusEl = document.getElementById('havenStatus');
        if (result.data.havenLayerAvailable) {
            statusEl.innerHTML = '<span class="badge bg-success">✓ Haven Layer Available</span>';
        } else {
            statusEl.innerHTML = '<span class="badge bg-warning">⚠ Haven Layer Not Available</span>';
        }
    } catch (error) {
        console.error('Failed to check Haven status:', error);
        document.getElementById('havenStatus').innerHTML = '<span class="badge bg-danger">✗ Error</span>';
    }
}

// Transform cached data to UI format
function transformCachedToUI(items, category) {
    if (!items || !Array.isArray(items)) return [];

    return items.map(item => {
        const m = item.metrics || {};

        if (category === 'fieldSprawl') {
            const customCount = m.customFieldCount || 0;
            return {
                object: item.component,
                customFieldCount: customCount,
                formulaFieldCount: m.formulaFieldCount || 0,
                regularFieldCount: m.regularFieldCount || 0,
                riskScore: customCount > 200 ? 90 : customCount > 100 ? 70 : 50
            };
        }
        if (category === 'complexFormulas') {
            const depth = m.dependencyDepth || 0;
            return {
                field: item.component,
                dependencyDepth: depth,
                totalDependencies: m.totalDependencies || 0,
                riskScore: depth > 7 ? 90 : depth > 4 ? 70 : 50
            };
        }
        if (category === 'highCoupling') {
            const inbound = m.inboundDependencies || m.inboundCount || 0;
            return {
                component: item.component,
                inboundCount: inbound,
                riskScore: inbound > 100 ? 90 : inbound > 50 ? 70 : 50
            };
        }
        if (category === 'unusedComponents') {
            return {
                component: item.component,
                parentObject: item.component?.split('.')[0] || 'Unknown',
                riskLevel: item.severity || 'low'
            };
        }
        // Default: return item with safe defaults
        return {
            ...item,
            riskScore: 50,
            component: item.component || 'Unknown'
        };
    });
}

// Analyze technical debt using CACHED summary (fast, precomputed)
async function analyzeTechnicalDebt() {
    const loadingSection = document.getElementById('techdebtLoadingSection');

    try {
        loadingSection.style.display = 'block';

        // Get org ID from OrgRegistry
        const orgId = await getOrgId();

        // Use CACHED summary endpoint (reads precomputed data from ArangoDB)
        const summaryResp = await fetch('/api/technical-debt/summary', {
            headers: { 'X-Org-Id': orgId }
        });
        const summary = await summaryResp.json();

        if (!summary.success || !summary.data) {
            throw new Error('Failed to load technical debt summary');
        }

        const cats = summary.data.debtCategories || {};

        // Transform cached data to UI-expected format
        updateTechnicalDebtUI(
            [],  // brittleComponents - not in cache
            transformCachedToUI(cats.fieldSprawl?.issues, 'fieldSprawl'),
            transformCachedToUI(cats.unusedComponents?.issues, 'unusedComponents'),
            transformCachedToUI(cats.complexFormulas?.issues, 'complexFormulas'),
            transformCachedToUI(cats.highCoupling?.issues, 'highCoupling'),
            [],  // circularDependencies - not in cache
            cats.apexCodeQuality?.issues || [],
            cats.flowQuality?.issues || [],
            cats.validationRuleQuality?.issues || []
        );

        // Show cache status
        console.log('✅ Technical debt loaded from precomputed cache');

    } catch (error) {
        console.error('Technical debt analysis failed:', error);
        alert('Failed to analyze technical debt. Check console for details.');
    } finally {
        loadingSection.style.display = 'none';
    }
}

// Store data for details modal (including code quality)
let techDebtData = {
    brittle: [],
    fieldSprawl: [],
    orphaned: [],
    complexFormulas: [],
    highCoupling: [],
    apexCodeQuality: [],
    flowQuality: [],
    validationRuleQuality: []
};

// Update Technical Debt UI with results (including code quality)
function updateTechnicalDebtUI(brittle, fieldSprawl, orphaned, complexFormulas, highCoupling, circularDeps, apexCodeQuality, flowQuality, validationRuleQuality) {
    // Store data for details modal
    techDebtData.brittle = brittle || [];
    techDebtData.fieldSprawl = fieldSprawl || [];
    techDebtData.orphaned = orphaned || [];
    techDebtData.complexFormulas = complexFormulas || [];
    techDebtData.highCoupling = highCoupling || [];
    techDebtData.apexCodeQuality = apexCodeQuality || [];
    techDebtData.flowQuality = flowQuality || [];
    techDebtData.validationRuleQuality = validationRuleQuality || [];

    // Update summary cards (existing)
    document.getElementById('brittleCount').textContent = brittle?.length || 0;
    document.getElementById('fieldSprawlCount').textContent = fieldSprawl?.length || 0;
    document.getElementById('orphanedCount').textContent = orphaned?.length || 0;
    document.getElementById('complexFormulaCount').textContent = complexFormulas?.length || 0;
    document.getElementById('highCouplingCount').textContent = highCoupling?.length || 0;
    document.getElementById('overallScore').textContent = calculateOverallScore(brittle, fieldSprawl, orphaned, complexFormulas, highCoupling, circularDeps);

    // Update summary cards (code quality)
    document.getElementById('apexCodeQualityCount').textContent = apexCodeQuality?.length || 0;
    document.getElementById('flowQualityCount').textContent = flowQuality?.length || 0;
    document.getElementById('validationRuleQualityCount').textContent = validationRuleQuality?.length || 0;

    // Update badges (existing)
    document.getElementById('brittleBadge').textContent = brittle?.length || 0;
    document.getElementById('fieldSprawlBadge').textContent = fieldSprawl?.length || 0;
    document.getElementById('orphanedBadge').textContent = orphaned?.length || 0;
    document.getElementById('complexFormulaBadge').textContent = complexFormulas?.length || 0;
    document.getElementById('highCouplingBadge').textContent = highCoupling?.length || 0;

    // Update badges (code quality)
    document.getElementById('apexCodeQualityBadge').textContent = apexCodeQuality?.length || 0;
    document.getElementById('flowQualityBadge').textContent = flowQuality?.length || 0;
    document.getElementById('validationRuleQualityBadge').textContent = validationRuleQuality?.length || 0;

    // Populate brittle components table
    const brittleTable = document.getElementById('brittleTable');
    if (brittle && brittle.length > 0) {
        brittleTable.innerHTML = brittle.map((b, index) => `
            <tr>
                <td><code class="text-danger">${b.component}</code></td>
                <td><span class="badge bg-danger">${b.inboundCount}</span></td>
                <td><span class="badge bg-danger">${b.dependencyDepth}</span></td>
                <td>${b.totalDependencies}</td>
                <td><span class="badge bg-danger">${b.riskScore}</span></td>
                <td>
                    <button class="btn btn-sm btn-outline-primary" onclick='getAIRecommendations(${JSON.stringify({
                        category: 'brittle-component',
                        component: b.component,
                        componentType: b.componentType || 'field',
                        severity: b.riskScore >= 8 ? 'critical' : b.riskScore >= 5 ? 'high' : 'medium',
                        priority: 1,
                        description: `High coupling (${b.inboundCount} refs) + complexity (depth ${b.dependencyDepth})`,
                        metrics: { inboundCount: b.inboundCount, dependencyDepth: b.dependencyDepth, totalDependencies: b.totalDependencies, riskScore: b.riskScore },
                        impact: `Changes to this component affect ${b.totalDependencies} dependencies`,
                        recommendation: 'Reduce coupling and break down complexity'
                    })})'>
                        <i class="bi bi-robot"></i> AI Advice
                    </button>
                </td>
            </tr>
        `).join('');
    } else {
        brittleTable.innerHTML = '<tr><td colspan="6" class="text-center text-success">✓ No brittle components found</td></tr>';
    }

    // Populate field sprawl table
    const fieldSprawlTable = document.getElementById('fieldSprawlTable');
    if (fieldSprawl && fieldSprawl.length > 0) {
        fieldSprawlTable.innerHTML = fieldSprawl.slice(0, 15).map((fs, index) => `
            <tr>
                <td><code class="${fs.customFieldCount >= 200 ? 'text-danger' : 'text-warning'}">${fs.object}</code></td>
                <td><span class="badge ${fs.customFieldCount >= 200 ? 'bg-danger' : 'bg-warning'}">${fs.customFieldCount}</span></td>
                <td>${fs.formulaFieldCount}</td>
                <td>${fs.regularFieldCount}</td>
                <td><span class="badge bg-${getRiskColor(fs.riskScore)}">${fs.riskScore.toFixed(1)}</span></td>
                <td>
                    <button class="btn btn-sm btn-outline-primary" onclick='getAIRecommendations(${JSON.stringify({
                        category: 'field-sprawl',
                        component: fs.object,
                        componentType: 'object',
                        severity: fs.customFieldCount >= 200 ? 'high' : 'medium',
                        priority: 2,
                        description: `Object has ${fs.customFieldCount} custom fields (${fs.formulaFieldCount} formulas)`,
                        metrics: { customFieldCount: fs.customFieldCount, formulaFieldCount: fs.formulaFieldCount, regularFieldCount: fs.regularFieldCount, riskScore: fs.riskScore },
                        impact: 'High field count causes slow page loads and maintenance complexity',
                        recommendation: 'Consider data model refactoring or using related objects'
                    })})'>
                        <i class="bi bi-robot"></i> AI Advice
                    </button>
                </td>
            </tr>
        `).join('');
    } else {
        fieldSprawlTable.innerHTML = '<tr><td colspan="6" class="text-center text-success">✓ No field sprawl found</td></tr>';
    }

    // Populate orphaned fields table
    const orphanedTable = document.getElementById('orphanedTable');
    if (orphaned && orphaned.length > 0) {
        orphanedTable.innerHTML = orphaned.slice(0, 20).map((o, index) => `
            <tr>
                <td><code>${o.component}</code></td>
                <td>${o.parentObject || 'N/A'}</td>
                <td><span class="badge bg-secondary">${o.riskScore}</span></td>
                <td>
                    <button class="btn btn-sm btn-outline-primary" onclick='getAIRecommendations(${JSON.stringify({
                        category: 'orphaned-field',
                        component: o.component,
                        componentType: 'field',
                        severity: 'low',
                        priority: 3,
                        description: `Field has zero automation references`,
                        metrics: { riskScore: o.riskScore, inboundCount: 0, outboundCount: 0 },
                        impact: 'May be safe to delete, but requires manual validation (layouts, reports, Apex)',
                        recommendation: 'Validate field is not used before deletion'
                    })})'>
                        <i class="bi bi-robot"></i> AI Advice
                    </button>
                </td>
            </tr>
        `).join('');
    } else {
        orphanedTable.innerHTML = '<tr><td colspan="4" class="text-center text-success">✓ No orphaned fields found</td></tr>';
    }

    // Populate complex formulas table with clickable rows
    const complexFormulaTable = document.getElementById('complexFormulaTable');
    if (complexFormulas && complexFormulas.length > 0) {
        complexFormulaTable.innerHTML = complexFormulas.slice(0, 20).map((f, index) => `
            <tr>
                <td><code>${f.component}</code></td>
                <td><span class="badge ${f.dependencyDepth >= 7 ? 'bg-danger' : 'bg-warning'}">${f.dependencyDepth}</span></td>
                <td>${f.totalDependencies}</td>
                <td><span class="badge bg-${getRiskColor(f.riskScore)}">${f.riskScore.toFixed(1)}</span></td>
                <td>
                    <button class="btn btn-sm btn-outline-primary" onclick='getAIRecommendations(${JSON.stringify({
                        category: 'complex-formula',
                        component: f.component,
                        componentType: f.componentType || 'field',
                        severity: f.dependencyDepth >= 7 ? 'high' : f.dependencyDepth >= 5 ? 'medium' : 'low',
                        priority: 2,
                        description: `Formula has dependency depth of ${f.dependencyDepth} with ${f.totalDependencies} total dependencies`,
                        metrics: { dependencyDepth: f.dependencyDepth, totalDependencies: f.totalDependencies, riskScore: f.riskScore },
                        impact: `Deep formula chains are hard to debug and prone to errors`,
                        recommendation: 'Break into intermediate fields or migrate to Flow/Apex'
                    })})'>
                        <i class="bi bi-robot"></i> AI Advice
                    </button>
                </td>
            </tr>
        `).join('');
    } else {
        complexFormulaTable.innerHTML = '<tr><td colspan="5" class="text-center text-muted">No complex formulas found</td></tr>';
    }

    // Populate high coupling table with clickable rows
    const highCouplingTable = document.getElementById('highCouplingTable');
    if (highCoupling && highCoupling.length > 0) {
        highCouplingTable.innerHTML = highCoupling.slice(0, 20).map((c, index) => `
            <tr>
                <td><code>${c.component}</code></td>
                <td>${c.inboundCount}</td>
                <td><span class="badge bg-${getRiskColor(c.riskScore)}">${c.riskScore.toFixed(1)}</span></td>
                <td>
                    <button class="btn btn-sm btn-outline-primary" onclick='getAIRecommendations(${JSON.stringify({
                        category: 'high-coupling',
                        component: c.component,
                        componentType: c.componentType || 'field',
                        severity: c.inboundCount >= 50 ? 'high' : 'medium',
                        priority: 2,
                        description: `Component has ${c.inboundCount} inbound dependencies`,
                        metrics: { inboundCount: c.inboundCount, riskScore: c.riskScore },
                        impact: `Changes affect ${c.inboundCount} dependent components`,
                        recommendation: 'Reduce dependencies or add comprehensive test coverage'
                    })})'>
                        <i class="bi bi-robot"></i> AI Advice
                    </button>
                </td>
            </tr>
        `).join('');
    } else {
        highCouplingTable.innerHTML = '<tr><td colspan="4" class="text-center text-muted">No high coupling components found</td></tr>';
    }

    // Populate Apex Code Quality table (NEW)
    const apexCodeQualityTable = document.getElementById('apexCodeQualityTableBody');
    if (apexCodeQuality && apexCodeQuality.length > 0) {
        apexCodeQualityTable.innerHTML = apexCodeQuality.map((issue) => `
            <tr>
                <td><code>${issue.component}</code></td>
                <td><span class="badge bg-danger">${issue.aiRecommendation?.codeSmell || issue.debtType || 'Unknown'}</span></td>
                <td>${issue.aiRecommendation?.metrics?.cyclomaticComplexity || issue.metrics?.cyclomaticComplexity || 'N/A'}</td>
                <td>${issue.aiRecommendation?.metrics?.classSize || issue.metrics?.classSize || 'N/A'}</td>
                <td><span class="badge bg-${issue.severity === 'critical' ? 'danger' : issue.severity === 'high' ? 'warning' : 'info'}">${issue.severity}</span></td>
                <td>
                    ${issue.aiEnhanced ? `
                        <button class="btn btn-sm btn-primary" onclick='showCodeQualityRecommendation(${JSON.stringify(issue)})'>
                            <i class="bi bi-robot"></i> View
                        </button>
                    ` : `
                        <button class="btn btn-sm btn-outline-primary" onclick='getAIRecommendations(${JSON.stringify({
                            category: 'apex-code-quality',
                            component: issue.component,
                            componentType: issue.componentType || 'apex',
                            severity: issue.severity,
                            priority: 1,
                            description: issue.description,
                            metrics: issue.metrics,
                            impact: issue.impact,
                            recommendation: issue.recommendation
                        })})'>
                            <i class="bi bi-robot"></i> Get AI Advice
                        </button>
                    `}
                </td>
            </tr>
        `).join('');
    } else {
        apexCodeQualityTable.innerHTML = '<tr><td colspan="6" class="text-center text-success">✓ No Apex code quality issues found</td></tr>';
    }

    // Populate Flow Quality table (NEW)
    const flowQualityTable = document.getElementById('flowQualityTableBody');
    if (flowQuality && flowQuality.length > 0) {
        flowQualityTable.innerHTML = flowQuality.map((issue) => `
            <tr>
                <td><code>${issue.component}</code></td>
                <td><span class="badge bg-warning">${issue.aiRecommendation?.flowAntiPattern || issue.debtType || 'Unknown'}</span></td>
                <td>${issue.aiRecommendation?.metrics?.totalElements || issue.metrics?.totalElements || 'N/A'}</td>
                <td>${issue.aiRecommendation?.metrics?.loopCount || issue.metrics?.loopCount || 'N/A'}</td>
                <td><span class="badge bg-${issue.severity === 'critical' ? 'danger' : issue.severity === 'high' ? 'warning' : 'info'}">${issue.severity}</span></td>
                <td>
                    ${issue.aiEnhanced ? `
                        <button class="btn btn-sm btn-primary" onclick='showCodeQualityRecommendation(${JSON.stringify(issue)})'>
                            <i class="bi bi-robot"></i> View
                        </button>
                    ` : `
                        <button class="btn btn-sm btn-outline-primary" onclick='getAIRecommendations(${JSON.stringify({
                            category: 'flow-quality',
                            component: issue.component,
                            componentType: issue.componentType || 'flow',
                            severity: issue.severity,
                            priority: 1,
                            description: issue.description,
                            metrics: issue.metrics,
                            impact: issue.impact,
                            recommendation: issue.recommendation
                        })})'>
                            <i class="bi bi-robot"></i> Get AI Advice
                        </button>
                    `}
                </td>
            </tr>
        `).join('');
    } else {
        flowQualityTable.innerHTML = '<tr><td colspan="6" class="text-center text-success">✓ No Flow quality issues found</td></tr>';
    }

    // Populate Validation Rule Quality table (NEW)
    const validationRuleQualityTable = document.getElementById('validationRuleQualityTableBody');
    if (validationRuleQuality && validationRuleQuality.length > 0) {
        validationRuleQualityTable.innerHTML = validationRuleQuality.map((issue) => `
            <tr>
                <td><code>${issue.component}</code></td>
                <td><span class="badge bg-warning">${issue.aiRecommendation?.validationAntiPattern || issue.debtType || 'Unknown'}</span></td>
                <td>${issue.aiRecommendation?.metrics?.characterCount || issue.metrics?.characterCount || 'N/A'} / 3900</td>
                <td>${issue.aiRecommendation?.metrics?.nestingDepth || issue.metrics?.nestingDepth || 'N/A'}</td>
                <td><span class="badge bg-${issue.severity === 'critical' ? 'danger' : issue.severity === 'high' ? 'warning' : 'info'}">${issue.severity}</span></td>
                <td>
                    ${issue.aiEnhanced ? `
                        <button class="btn btn-sm btn-primary" onclick='showCodeQualityRecommendation(${JSON.stringify(issue)})'>
                            <i class="bi bi-robot"></i> View
                        </button>
                    ` : `
                        <button class="btn btn-sm btn-outline-primary" onclick='getAIRecommendations(${JSON.stringify({
                            category: 'validation-rule-quality',
                            component: issue.component,
                            componentType: issue.componentType || 'validation-rule',
                            severity: issue.severity,
                            priority: 1,
                            description: issue.description,
                            metrics: issue.metrics,
                            impact: issue.impact,
                            recommendation: issue.recommendation
                        })})'>
                            <i class="bi bi-robot"></i> Get AI Advice
                        </button>
                    `}
                </td>
            </tr>
        `).join('');
    } else {
        validationRuleQualityTable.innerHTML = '<tr><td colspan="6" class="text-center text-success">✓ No validation rule quality issues found</td></tr>';
    }
}

// Show code quality recommendation modal (for AI-enhanced issues)
function showCodeQualityRecommendation(issue) {
    if (!issue || !issue.aiRecommendation) {
        alert('No AI recommendation available for this issue');
        return;
    }

    const rec = issue.aiRecommendation;
    const severity = issue.severity || 'medium';
    const severityClass = severity === 'critical' ? 'danger' : severity === 'high' ? 'warning' : 'info';

    // Determine which type of recommendation we have
    const isApex = rec.codeSmell !== undefined;
    const isFlow = rec.flowAntiPattern !== undefined;
    const isValidation = rec.validationAntiPattern !== undefined;

    const detailsHTML = `
        <div class="modal fade" id="codeQualityModal" tabindex="-1">
            <div class="modal-dialog modal-lg">
                <div class="modal-content">
                    <div class="modal-header bg-${severityClass} text-white">
                        <h5 class="modal-title">
                            <i class="bi bi-${isApex ? 'code-slash' : isFlow ? 'diagram-3' : 'shield-check'}"></i>
                            ${issue.component}
                        </h5>
                        <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
                    </div>
                    <div class="modal-body">
                        <h6>AI Analysis</h6>
                        <table class="table table-sm">
                            <tr><th>Component:</th><td><code>${issue.component}</code></td></tr>
                            <tr><th>Type:</th><td><span class="badge bg-secondary">${issue.componentType}</span></td></tr>
                            <tr><th>Anti-Pattern:</th><td><span class="badge bg-${severityClass}">${rec.codeSmell || rec.flowAntiPattern || rec.validationAntiPattern}</span></td></tr>
                            <tr><th>Severity:</th><td><span class="badge bg-${severityClass}">${severity}</span></td></tr>
                        </table>

                        <h6 class="mt-4">Root Cause</h6>
                        <div class="alert alert-info">
                            ${rec.rootCause || 'No root cause analysis available'}
                        </div>

                        <h6>Risk Assessment</h6>
                        <div class="row mb-3">
                            <div class="col-6">
                                <strong>Change Risk:</strong> <span class="badge bg-${rec.riskAssessment?.changeRisk === 'critical' ? 'danger' : 'warning'}">${rec.riskAssessment?.changeRisk || 'N/A'}</span>
                            </div>
                            <div class="col-6">
                                <strong>Estimated Effort:</strong> ${rec.riskAssessment?.estimatedEffort || 'Unknown'}
                            </div>
                        </div>

                        ${rec.quickWins && rec.quickWins.length > 0 ? `
                            <h6>Quick Wins (< 1 hour)</h6>
                            <ul class="list-group mb-3">
                                ${rec.quickWins.map(win => `<li class="list-group-item">${win}</li>`).join('')}
                            </ul>
                        ` : ''}

                        ${rec.optimizationSteps && rec.optimizationSteps.length > 0 ? `
                            <h6>Optimization Steps</h6>
                            ${rec.optimizationSteps.map((step, idx) => `
                                <div class="card mb-2">
                                    <div class="card-header bg-light">
                                        <strong>Step ${step.order || idx + 1}:</strong> ${step.title}
                                        <span class="badge bg-${step.risk === 'high' ? 'danger' : step.risk === 'medium' ? 'warning' : 'success'} float-end">${step.risk} risk</span>
                                    </div>
                                    <div class="card-body">
                                        <p>${step.description}</p>
                                        ${step.formulaExample || step.flowExample ? `
                                            <pre class="bg-light p-2 rounded small"><code>${step.formulaExample || step.flowExample}</code></pre>
                                        ` : ''}
                                        <p class="mb-0 text-muted small"><strong>Effort:</strong> ${step.effort}</p>
                                    </div>
                                </div>
                            `).join('')}
                        ` : ''}

                        ${rec.refactoringSteps && rec.refactoringSteps.length > 0 ? `
                            <h6>Refactoring Steps</h6>
                            ${rec.refactoringSteps.map((step, idx) => `
                                <div class="card mb-2">
                                    <div class="card-header bg-light">
                                        <strong>Step ${step.order || idx + 1}:</strong> ${step.title}
                                        <span class="badge bg-${step.risk === 'high' ? 'danger' : step.risk === 'medium' ? 'warning' : 'success'} float-end">${step.risk} risk</span>
                                    </div>
                                    <div class="card-body">
                                        <p>${step.description}</p>
                                        ${step.codeExample ? `
                                            <pre class="bg-light p-2 rounded small"><code>${step.codeExample}</code></pre>
                                        ` : ''}
                                        <p class="mb-0 text-muted small"><strong>Effort:</strong> ${step.effort}</p>
                                    </div>
                                </div>
                            `).join('')}
                        ` : ''}

                        ${rec.longTermStrategy ? `
                            <h6 class="mt-4">Long-Term Strategy</h6>
                            <div class="alert alert-secondary">
                                ${rec.longTermStrategy}
                            </div>
                        ` : ''}
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Close</button>
                    </div>
                </div>
            </div>
        </div>
    `;

    // Remove existing modal if any
    const existingModal = document.getElementById('codeQualityModal');
    if (existingModal) existingModal.remove();

    // Add new modal
    document.body.insertAdjacentHTML('beforeend', detailsHTML);

    // Show modal
    const modal = new bootstrap.Modal(document.getElementById('codeQualityModal'));
    modal.show();
}

// Show formula field details modal
function showFormulaDetails(index) {
    const formula = techDebtData.complexFormulas[index];
    if (!formula) return;

    const severity = formula.dependencyDepth >= 7 ? 'High' : formula.dependencyDepth >= 5 ? 'Medium' : 'Low';
    const severityClass = formula.dependencyDepth >= 7 ? 'danger' : formula.dependencyDepth >= 5 ? 'warning' : 'info';

    const detailsHTML = `
        <div class="modal fade" id="techDebtDetailsModal" tabindex="-1">
            <div class="modal-dialog modal-lg">
                <div class="modal-content">
                    <div class="modal-header bg-${severityClass} text-white">
                        <h5 class="modal-title">
                            <i class="bi bi-calculator"></i>
                            ${formula.component}
                        </h5>
                        <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
                    </div>
                    <div class="modal-body">
                        <h6>Formula Field Information</h6>
                        <table class="table table-sm">
                            <tr><th>Component:</th><td><code>${formula.component}</code></td></tr>
                            <tr><th>Type:</th><td><span class="badge bg-secondary">${formula.componentType || 'Formula Field'}</span></td></tr>
                            <tr><th>Dependency Depth:</th><td><span class="badge bg-${severityClass}">${formula.dependencyDepth} levels</span></td></tr>
                            <tr><th>Total Dependencies:</th><td><span class="badge bg-info">${formula.totalDependencies}</span></td></tr>
                            <tr><th>Risk Score:</th><td><span class="badge bg-${getRiskColor(formula.riskScore)}">${formula.riskScore.toFixed(1)}/10</span></td></tr>
                            <tr><th>Severity:</th><td><span class="badge bg-${severityClass}">${severity}</span></td></tr>
                        </table>

                        <h6 class="mt-4">Haven Layer Analysis</h6>
                        <div class="alert alert-${severityClass}">
                            <strong>Impact:</strong> ${getFormulaImpact(formula)}<br>
                            <strong>Recommendation:</strong> ${getFormulaRecommendation(formula)}<br>
                            <strong>Priority:</strong> ${severity}<br>
                            <strong>Analysis Source:</strong> Zero-latency Haven Layer (${formula.totalDependencies} dependencies pre-computed)
                        </div>

                        <h6 class="mt-4">Technical Details</h6>
                        <ul>
                            <li><strong>Dependency Chain:</strong> This formula references ${formula.totalDependencies} other components across ${formula.dependencyDepth} levels</li>
                            <li><strong>Calculation Complexity:</strong> ${getComplexityDescription(formula.dependencyDepth)}</li>
                            <li><strong>Maintenance Risk:</strong> ${getMaintenanceRisk(formula.dependencyDepth)}</li>
                        </ul>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Close</button>
                    </div>
                </div>
            </div>
        </div>
    `;

    // Remove existing modal if any
    const existingModal = document.getElementById('techDebtDetailsModal');
    if (existingModal) existingModal.remove();

    // Add new modal
    document.body.insertAdjacentHTML('beforeend', detailsHTML);

    // Show modal
    const modal = new bootstrap.Modal(document.getElementById('techDebtDetailsModal'));
    modal.show();
}

// Show high coupling component details modal
function showCouplingDetails(index) {
    const component = techDebtData.highCoupling[index];
    if (!component) return;

    const severity = component.inboundCount >= 50 ? 'High' : component.inboundCount >= 25 ? 'Medium' : 'Low';
    const severityClass = component.inboundCount >= 50 ? 'danger' : component.inboundCount >= 25 ? 'warning' : 'info';

    const detailsHTML = `
        <div class="modal fade" id="techDebtDetailsModal" tabindex="-1">
            <div class="modal-dialog modal-lg">
                <div class="modal-content">
                    <div class="modal-header bg-${severityClass} text-white">
                        <h5 class="modal-title">
                            <i class="bi bi-diagram-3"></i>
                            ${component.component}
                        </h5>
                        <button type="button" class="btn-close btn-close-white" data-bs-dismiss="modal"></button>
                    </div>
                    <div class="modal-body">
                        <h6>High Coupling Component Information</h6>
                        <table class="table table-sm">
                            <tr><th>Component:</th><td><code>${component.component}</code></td></tr>
                            <tr><th>Type:</th><td><span class="badge bg-secondary">${component.componentType || 'Field'}</span></td></tr>
                            <tr><th>Dependencies:</th><td><span class="badge bg-${severityClass}">${component.inboundCount}</span></td></tr>
                            <tr><th>Risk Score:</th><td><span class="badge bg-${getRiskColor(component.riskScore)}">${component.riskScore.toFixed(1)}/10</span></td></tr>
                            <tr><th>Coupling Severity:</th><td><span class="badge bg-${severityClass}">${severity}</span></td></tr>
                        </table>

                        <h6 class="mt-4">Haven Layer Analysis</h6>
                        <div class="alert alert-${severityClass}">
                            <strong>Impact:</strong> ${getCouplingImpact(component)}<br>
                            <strong>Recommendation:</strong> ${getCouplingRecommendation(component)}<br>
                            <strong>Priority:</strong> ${severity}<br>
                            <strong>Analysis Source:</strong> Haven Layer graph analysis (${component.inboundCount} inbound edges)
                        </div>

                        <h6 class="mt-4">Technical Details</h6>
                        <ul>
                            <li><strong>Coupling Ratio:</strong> ${component.inboundCount} components depend on this field</li>
                            <li><strong>Change Risk:</strong> ${getChangeImpact(component.inboundCount)}</li>
                            <li><strong>Testing Complexity:</strong> ${getTestingComplexity(component.inboundCount)}</li>
                        </ul>
                    </div>
                    <div class="modal-footer">
                        <button type="button" class="btn btn-secondary" data-bs-dismiss="modal">Close</button>
                    </div>
                </div>
            </div>
        </div>
    `;

    // Remove existing modal if any
    const existingModal = document.getElementById('techDebtDetailsModal');
    if (existingModal) existingModal.remove();

    // Add new modal
    document.body.insertAdjacentHTML('beforeend', detailsHTML);

    // Show modal
    const modal = new bootstrap.Modal(document.getElementById('techDebtDetailsModal'));
    modal.show();
}

// Helper functions for details modal
function getFormulaImpact(formula) {
    if (formula.dependencyDepth >= 7) {
        return 'Critical - Deep formula chains are hard to debug, slow to calculate, and prone to errors';
    } else if (formula.dependencyDepth >= 5) {
        return 'High - This formula has significant complexity that may impact maintainability';
    }
    return 'Medium - Formula has moderate complexity';
}

function getFormulaRecommendation(formula) {
    if (formula.dependencyDepth >= 7) {
        return 'Consider breaking this formula into multiple intermediate fields or migrating logic to Flow/Apex';
    } else if (formula.dependencyDepth >= 5) {
        return 'Review formula logic for simplification opportunities';
    }
    return 'Monitor for future complexity growth';
}

function getComplexityDescription(depth) {
    if (depth >= 7) return 'Very High - May cause performance issues';
    if (depth >= 5) return 'High - Increases maintenance burden';
    if (depth >= 3) return 'Moderate - Manageable but should be monitored';
    return 'Low';
}

function getMaintenanceRisk(depth) {
    if (depth >= 7) return 'Very High - Changes require extensive testing';
    if (depth >= 5) return 'High - Changes may have unexpected side effects';
    if (depth >= 3) return 'Moderate - Standard testing recommended';
    return 'Low';
}

function getCouplingImpact(component) {
    if (component.inboundCount >= 50) {
        return 'Critical - Changes to this component will affect ' + component.inboundCount + ' other components';
    } else if (component.inboundCount >= 25) {
        return 'High - Widely used component with significant downstream dependencies';
    }
    return 'Medium - Moderate coupling that requires careful change management';
}

function getCouplingRecommendation(component) {
    if (component.inboundCount >= 50) {
        return 'Implement comprehensive test coverage before making any changes. Consider refactoring to reduce coupling.';
    } else if (component.inboundCount >= 25) {
        return 'Ensure thorough testing of all dependent components when making changes';
    }
    return 'Follow standard testing practices for component changes';
}

function getChangeImpact(count) {
    if (count >= 50) return 'Very High - Changes ripple through ' + count + ' components';
    if (count >= 25) return 'High - Affects many dependent components';
    return 'Moderate - Standard change management applies';
}

function getTestingComplexity(count) {
    if (count >= 50) return 'Very High - Requires extensive regression testing';
    if (count >= 25) return 'High - Test all dependent formulas and flows';
    return 'Moderate - Standard test coverage needed';
}

// Calculate overall technical debt score
function calculateOverallScore(brittle, fieldSprawl, orphaned, complexFormulas, highCoupling, circularDeps) {
    let score = 0;

    // Brittle components (max 20 points - CRITICAL)
    if (brittle?.length) {
        score += Math.min(20, brittle.length * 20);  // Even 1 is critical
    }

    // Field sprawl (max 15 points)
    if (fieldSprawl?.length) {
        score += Math.min(15, (fieldSprawl.length / 10) * 15);
    }

    // Complex formulas contribution (max 20 points)
    if (complexFormulas?.length) {
        score += Math.min(20, (complexFormulas.length / 100) * 20);
    }

    // High coupling contribution (max 15 points)
    if (highCoupling?.length) {
        score += Math.min(15, (highCoupling.length / 50) * 15);
    }

    // Orphaned fields (max 10 points - low priority)
    if (orphaned?.length) {
        score += Math.min(10, (orphaned.length / 100) * 10);
    }

    // Circular dependencies contribution (max 20 points - critical)
    if (circularDeps?.totalCycles) {
        score += Math.min(20, circularDeps.totalCycles * 10);
    }

    return Math.round(score);
}

// Get risk color based on score
function getRiskColor(score) {
    if (score >= 8) return 'danger';
    if (score >= 5) return 'warning';
    return 'info';
}

// Get AI-powered recommendations for a technical debt item
async function getAIRecommendations(debtItem) {
    // Show modal
    const modal = new bootstrap.Modal(document.getElementById('aiRecommendationsModal'));
    modal.show();

    // Show loading state
    document.getElementById('aiLoadingState').classList.remove('d-none');
    document.getElementById('aiErrorState').classList.add('d-none');
    document.getElementById('aiRecommendationsContent').classList.add('d-none');

    try {
        // Get org ID from OrgRegistry
        const orgId = await getOrgId();
        // Call AI recommendation API
        const response = await fetch('/api/technical-debt/recommend', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Org-Id': orgId
            },
            body: JSON.stringify(debtItem)
        });

        const result = await response.json();
        console.log('AI Recommendations API Response:', result);

        if (!result.success) {
            throw new Error(result.error || 'Failed to get AI recommendations');
        }

        console.log('AI Recommendations Data:', result.data);

        // Hide loading, show content
        document.getElementById('aiLoadingState').classList.add('d-none');
        document.getElementById('aiRecommendationsContent').classList.remove('d-none');

        // Populate modal with recommendations
        populateAIRecommendations(result.data);

    } catch (error) {
        console.error('Failed to get AI recommendations:', error);
        document.getElementById('aiLoadingState').classList.add('d-none');
        document.getElementById('aiErrorState').classList.remove('d-none');
        document.getElementById('aiErrorMessage').textContent = error.message;
    }
}

// Populate AI recommendations modal with data
function populateAIRecommendations(data) {
    console.log('populateAIRecommendations called with:', data);
    console.log('Root cause:', data.rootCause);
    console.log('Steps:', data.steps);

    try {
        // Component Info
        document.getElementById('aiComponent').textContent = data.debtItem?.component || 'Unknown';
        document.getElementById('aiCategory').textContent = data.debtItem?.category || 'Unknown';
        document.getElementById('aiCategory').className = `badge bg-secondary`;

        const severity = data.debtItem?.severity || 'medium';
        document.getElementById('aiSeverity').textContent = severity.toUpperCase();
        document.getElementById('aiSeverity').className = `badge bg-${severity === 'critical' ? 'danger' : severity === 'high' ? 'warning' : 'secondary'}`;

        // Root Cause
        console.log('Setting root cause...');
        document.getElementById('aiRootCause').textContent = data.rootCause || 'No root cause analysis available';
        console.log('Root cause set');

    // Risk Assessment
    if (data.riskAssessment) {
        const changeRisk = data.riskAssessment.changeRisk || 'medium';
        document.getElementById('aiChangeRisk').textContent = changeRisk.toUpperCase();
        document.getElementById('aiChangeRisk').className = `badge bg-${changeRisk === 'critical' ? 'danger' : changeRisk === 'high' ? 'warning' : 'info'}`;

        document.getElementById('aiImpactRadius').textContent = data.riskAssessment.impactRadius || 'N/A';
        document.getElementById('aiEffort').textContent = data.riskAssessment.estimatedEffort || 'Unknown';

        const testingComplexity = data.riskAssessment.testingComplexity || 'medium';
        document.getElementById('aiTestingComplexity').textContent = testingComplexity.toUpperCase();
        document.getElementById('aiTestingComplexity').className = `badge bg-${testingComplexity === 'high' ? 'warning' : 'info'}`;
    }

    // Quick Wins
    const quickWinsList = document.getElementById('aiQuickWins');
    if (data.quickWins && data.quickWins.length > 0) {
        quickWinsList.innerHTML = data.quickWins.map(win => `<li>${win}</li>`).join('');
    } else {
        quickWinsList.innerHTML = '<li>No quick wins identified</li>';
    }

    // Remediation Steps
    const stepsDiv = document.getElementById('aiSteps');
    if (data.steps && data.steps.length > 0) {
        stepsDiv.innerHTML = data.steps.map((step, index) => `
            <div class="card mb-2">
                <div class="card-header bg-light d-flex justify-content-between align-items-center">
                    <strong>Step ${step.order || index + 1}: ${step.title}</strong>
                    <span class="badge bg-${step.risk === 'high' ? 'danger' : step.risk === 'medium' ? 'warning' : 'success'}">${step.risk} risk</span>
                </div>
                <div class="card-body">
                    <p><strong>Type:</strong> <span class="badge bg-primary">${step.type}</span></p>
                    <p><strong>Description:</strong> ${step.description}</p>
                    ${step.specificActions && step.specificActions.length > 0 ? `
                        <p><strong>Actions:</strong></p>
                        <ul>
                            ${step.specificActions.map(action => `<li>${action}</li>`).join('')}
                        </ul>
                    ` : ''}
                    ${step.codeExample ? `
                        <p><strong>Code Example:</strong></p>
                        <pre class="bg-light p-2 rounded"><code>${step.codeExample}</code></pre>
                    ` : ''}
                    ${step.salesforceBestPractice ? `
                        <p class="mb-0"><strong>Best Practice:</strong> <em>${step.salesforceBestPractice}</em></p>
                    ` : ''}
                    <p class="mb-0 text-muted small"><strong>Estimated Effort:</strong> ${step.effort || 'Unknown'}</p>
                </div>
            </div>
        `).join('');
    } else {
        stepsDiv.innerHTML = '<p class="text-muted">No detailed steps available</p>';
    }

    // Long-Term Strategy
    document.getElementById('aiLongTermStrategy').textContent = data.longTermStrategy || 'No long-term strategy provided';

    // Prevention Strategy
    document.getElementById('aiPreventionStrategy').textContent = data.preventionStrategy || 'No prevention strategy provided';

    // Expected Impact
    if (data.estimatedImpact) {
        document.getElementById('aiPerformanceGain').textContent = data.estimatedImpact.performanceImprovement || 'N/A';
        document.getElementById('aiMaintainabilityGain').textContent = data.estimatedImpact.maintainabilityGain || 'N/A';
        document.getElementById('aiRiskReduction').textContent = data.estimatedImpact.riskReduction || 'N/A';
    }

    // Metadata
    if (data.metadata) {
        document.getElementById('aiAnalyzedAt').textContent = new Date(data.metadata.analyzedAt).toLocaleString();
        document.getElementById('aiModel').textContent = data.metadata.modelUsed || 'Unknown';
        document.getElementById('aiTokens').textContent = data.metadata.tokensUsed || '0';
    }

    console.log('All fields populated successfully');
    } catch (error) {
        console.error('Error populating AI recommendations:', error);
        console.error('Error stack:', error.stack);
        throw error;
    }
}

// Initialize Technical Debt tab listeners
document.addEventListener('DOMContentLoaded', function() {
    // Initialize Technical Debt tab when shown
    const techdebtTab = document.getElementById('techdebt-tab');
    if (techdebtTab) {
        techdebtTab.addEventListener('shown.bs.tab', async function() {
            await checkHavenStatus();
        });
    }

    // Set up Technical Debt analyze button
    const analyzeBtn = document.getElementById('analyzeTechDebtBtn');
    if (analyzeBtn) {
        analyzeBtn.addEventListener('click', async function() {
            await analyzeTechnicalDebt();
        });
    }
});
