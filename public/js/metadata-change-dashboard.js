// Metadata Change Dashboard JavaScript
// Integrates with GitHubImpactAgentService for metadata change analysis

let currentOrgId = null;
let currentChanges = [];
let currentFilter = 'all';
let selectedChange = null;
let hypoCommands = []; // Available slash commands for hypothetical tab

// ============================================
// CACHING - localStorage with TTL
// ============================================
const CACHE_VERSION = 1;
const CHANGES_CACHE_TTL = 30 * 60 * 1000; // 30 minutes for changes data
const BLAST_CACHE_TTL = 60 * 60 * 1000;   // 1 hour for blast radius (more stable)
const QUERY_CACHE_TTL = 30 * 60 * 1000;   // 30 minutes for hypothetical queries
const INTENTS_CACHE_TTL = 24 * 60 * 60 * 1000; // 24 hours for intents list (rarely changes)

// Generic cache helpers
function getCacheKey(prefix, ...parts) {
    return `mcd:v${CACHE_VERSION}:${prefix}:${parts.join(':')}`;
}

function getFromCache(key, ttl) {
    try {
        const cached = localStorage.getItem(key);
        if (!cached) return null;

        const { data, timestamp } = JSON.parse(cached);
        if (Date.now() - timestamp > ttl) {
            localStorage.removeItem(key);
            return null;
        }
        console.log(`Cache hit: ${key} (age: ${Math.round((Date.now() - timestamp) / 1000)}s)`);
        return data;
    } catch (e) {
        console.error('Cache read error:', e);
        return null;
    }
}

function setInCache(key, data) {
    try {
        localStorage.setItem(key, JSON.stringify({
            data,
            timestamp: Date.now()
        }));
    } catch (e) {
        console.error('Cache write error:', e);
    }
}

/**
 * Extract collection name from various path formats
 * Handles: "org_xxx_reports/Name", "reports/Name", full node IDs
 * Returns just the collection: "reports", "flows", "apex_classes", etc.
 */
function extractCollectionName(path) {
    if (!path || typeof path !== 'string') return 'component';

    // Remove org prefix: org_xxx_reports/Name -> reports/Name
    let cleaned = path.replace(/^org_[^_]+_/, '');

    // Extract collection before the slash: reports/Name -> reports
    const slashIdx = cleaned.indexOf('/');
    if (slashIdx > 0) {
        return cleaned.substring(0, slashIdx);
    }

    // If no slash, might just be collection name already
    return cleaned || 'component';
}

// Changes cache
function getChangesCacheKey(orgId, hoursAgo) {
    return getCacheKey('changes', orgId, hoursAgo);
}

function getCachedChanges(orgId, hoursAgo) {
    return getFromCache(getChangesCacheKey(orgId, hoursAgo), CHANGES_CACHE_TTL);
}

function setCachedChanges(orgId, hoursAgo, data) {
    setInCache(getChangesCacheKey(orgId, hoursAgo), data);
    console.log('Changes cached successfully');
}

// Blast radius cache
function getBlastCacheKey(orgId, component) {
    return getCacheKey('blast', orgId, component);
}

function getCachedBlast(orgId, component) {
    return getFromCache(getBlastCacheKey(orgId, component), BLAST_CACHE_TTL);
}

function setCachedBlast(orgId, component, data) {
    setInCache(getBlastCacheKey(orgId, component), data);
}

// Hypothetical query cache
function getQueryCacheKey(orgId, query) {
    // Hash the query for shorter keys
    const queryHash = query.toLowerCase().replace(/\s+/g, '-').substring(0, 50);
    return getCacheKey('query', orgId, queryHash);
}

function getCachedQuery(orgId, query) {
    return getFromCache(getQueryCacheKey(orgId, query), QUERY_CACHE_TTL);
}

function setCachedQuery(orgId, query, data) {
    setInCache(getQueryCacheKey(orgId, query), data);
}

// Intents cache (global, not per-org)
function getCachedIntents() {
    return getFromCache(getCacheKey('intents', 'global'), INTENTS_CACHE_TTL);
}

function setCachedIntents(data) {
    setInCache(getCacheKey('intents', 'global'), data);
}

// Initialize on page load
document.addEventListener('DOMContentLoaded', async function() {
    // Initialize hypothetical query input
    initHypoQueryInput();
    // Load available commands
    loadHypoCommands();
    // Load org from registry
    await loadOrganizations();

    // Auto-load changes for default org
    if (currentOrgId) {
        await loadChanges();
    }
});

/**
 * Load organizations from API - respects URL params and sessionStorage
 */
async function loadOrganizations() {
    const orgSelector = document.getElementById('orgSelector');
    try {
        const response = await fetch('/api/org/context');
        const data = await response.json();
        if (data.success && data.data?.orgId) {
            const allOrgs = (data.data.allOrgs || []).filter(o =>
                typeof o.orgId === 'string' && o.orgId.startsWith('00D')
            );

            // PRIORITY: URL param > sessionStorage > API default
            const urlParams = new URLSearchParams(window.location.search);
            const urlOrgId = urlParams.get('orgId');
            const savedOrgId = sessionStorage.getItem('selectedOrgId');

            let targetOrgId = data.data.orgId;
            let targetOrgName = data.data.orgName || data.data.orgId;

            if (urlOrgId) {
                const urlOrg = allOrgs.find(o => o.orgId === urlOrgId);
                if (urlOrg) {
                    targetOrgId = urlOrgId;
                    targetOrgName = urlOrg.name || urlOrgId;
                    sessionStorage.setItem('selectedOrgId', urlOrgId);
                }
            } else if (savedOrgId) {
                const savedOrg = allOrgs.find(o => o.orgId === savedOrgId);
                if (savedOrg) {
                    targetOrgId = savedOrgId;
                    targetOrgName = savedOrg.name || savedOrgId;
                }
            }

            currentOrgId = targetOrgId;
            if (orgSelector) {
                const options = allOrgs.map(o => {
                    const selected = o.orgId === currentOrgId ? ' selected' : '';
                    return `<option value="${o.orgId}"${selected}>${o.name || o.orgId}</option>`;
                }).join('');
                orgSelector.innerHTML = options;
            }
        }
    } catch (error) {
        console.error('Failed to load organizations:', error);
    }
}

/**
 * Load metadata changes for selected time range
 * Uses new Intent/Recipe architecture via /api/analytics/recipe/metadata-changes
 * CACHING: Checks localStorage first for instant render, then fetches fresh in background
 */
async function loadChanges(hoursAgo = 72) {
    if (!currentOrgId) {
        alert('Please select an organization first');
        return;
    }

    const hoursKey = parseInt(hoursAgo) || 168;

    // Check cache first for instant render
    const cached = getCachedChanges(currentOrgId, hoursKey);
    if (cached) {
        console.log('Using cached changes data');
        renderChangesFromResult(cached, true);
    }

    try {
        console.log(`Loading changes for org ${currentOrgId}, hoursAgo=${hoursKey}`);

        // Show loading state only if no cache
        if (!cached) {
            updateLoadingState(true);
        }

        // Use new Intent/Recipe architecture
        const response = await fetch('/api/analytics/recipe/metadata-changes', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                orgId: currentOrgId,
                hoursAgo: hoursKey,
                limit: 100
            })
        });

        const data = await response.json();
        console.log('API Response:', data);

        if (data.success && data.result) {
            const result = data.result.data || data.result;

            // Cache the fresh data
            setCachedChanges(currentOrgId, hoursKey, result);

            // Render if no cache was used, or if data might have changed
            if (!cached) {
                renderChangesFromResult(result, false);
            } else {
                // Check if data changed - if so re-render
                const newCount = result.recentChanges?.length || 0;
                const cachedCount = cached.recentChanges?.length || 0;
                if (newCount !== cachedCount) {
                    console.log(`Data changed (${cachedCount} -> ${newCount}), re-rendering`);
                    renderChangesFromResult(result, false);
                }
            }
        } else if (!cached) {
            // Only show error if we have no cached data to fall back on
            showError('Failed to load changes: ' + (data.error || 'Unknown error'));
        }
    } catch (error) {
        console.error('Error loading changes:', error);
        if (!cached) {
            showError('Failed to load changes: ' + error.message);
        }
    } finally {
        updateLoadingState(false);
    }
}

/**
 * Render changes from result data (used by both cache and fresh fetch)
 */
function renderChangesFromResult(result, fromCache) {
    currentChanges = result.recentChanges || [];
    console.log(`Rendering ${currentChanges.length} changes${fromCache ? ' (from cache)' : ''}`);

    updateSummaryStats({
        changes: currentChanges,
        totalChanges: result.totalChanges,
        changesByType: result.changesByType,
        highRiskChanges: result.highRiskChanges
    });
    renderChangesTable(currentChanges);
    renderTimeline(currentChanges);

    // Load recommendations if we have changes
    // Note: blast data inside recommendations has its own cache, so this is fast on repeat loads
    if (currentChanges.length > 0) {
        loadRecommendations();
    }
}

/**
 * Update summary statistics
 */
function updateSummaryStats(data) {
    const changes = data.changes || [];

    // Total changes
    document.getElementById('totalChanges').textContent = changes.length;

    // Critical count (risk score >= 7)
    const criticalChanges = changes.filter(c => (c.riskScore || 0) >= 7);
    document.getElementById('criticalCount').textContent = criticalChanges.length;

    // Average blast radius
    const totalImpacts = changes.reduce((sum, c) => sum + (c.totalImpacts || 0), 0);
    const avgBlastRadius = changes.length > 0 ? Math.round(totalImpacts / changes.length) : 0;
    document.getElementById('avgBlastRadius').textContent = avgBlastRadius;

    // Recommendation count (one per critical change)
    document.getElementById('recommendationCount').textContent = criticalChanges.length;
}

/**
 * Render changes table
 */
function renderChangesTable(changes) {
    const tbody = document.getElementById('changesTableBody');
    if (!tbody) return;

    if (changes.length === 0) {
        tbody.innerHTML = `
            <tr>
                <td colspan="7" class="text-center text-muted py-5">
                    <i class="bi bi-inbox fs-1 d-block mb-2"></i>
                    No metadata changes found for this time range
                </td>
            </tr>
        `;
        return;
    }

    // Filter changes if needed
    const filteredChanges = currentFilter === 'all'
        ? changes
        : changes.filter(c => c.changeType === currentFilter);

    tbody.innerHTML = filteredChanges.map(change => {
        const riskLevel = getRiskLevel(change.riskScore);
        const riskBadgeClass = getRiskBadgeClass(riskLevel);
        const changeTypeBadge = getChangeTypeBadgeClass(change.changeType);

        // Parse Object.Field format for better display
        const fullName = change.objectName || 'Unknown';
        const parts = fullName.split('.');
        const objName = parts[0] || fullName;
        const fieldName = parts.length > 1 ? parts.slice(1).join('.') : null;

        return `
            <tr onclick="showChangeDetail('${change._key}')" style="cursor: pointer;">
                <td>
                    <div class="d-flex align-items-center">
                        <div class="metadata-type-icon me-2">
                            <i class="bi ${getMetadataIcon(change.metadataType)}"></i>
                        </div>
                        <div>
                            ${fieldName ? `
                                <small class="text-muted d-block">${objName}</small>
                                <strong>${fieldName}</strong>
                            ` : `
                                <strong>${fullName}</strong>
                            `}
                        </div>
                    </div>
                </td>
                <td><span class="badge bg-secondary">${change.metadataType || 'Unknown'}</span></td>
                <td><span class="badge ${changeTypeBadge}">${change.changeType}</span></td>
                <td>
                    <div class="d-flex align-items-center">
                        <span class="badge ${riskBadgeClass} me-2">${change.riskScore || 0}/10</span>
                        <small class="text-muted">${riskLevel}</small>
                    </div>
                </td>
                <td>
                    <div class="blast-radius-indicator mb-1">
                        <div class="blast-radius-fill ${riskBadgeClass.replace('risk-badge', 'bg')}"
                             style="width: ${Math.min((change.totalImpacts || 0) * 2, 100)}%"></div>
                    </div>
                    <small class="text-muted">${change.totalImpacts || 0} components</small>
                </td>
                <td><small>${formatDate(change.detectedAt)}</small></td>
                <td>
                    <button class="btn btn-sm btn-outline-primary" onclick="event.stopPropagation(); viewBlastRadius('${change._key}')">
                        <i class="bi bi-diagram-3"></i>
                    </button>
                </td>
            </tr>
        `;
    }).join('');
}

/**
 * Filter changes by type
 */
function filterChanges(type) {
    currentFilter = type;
    renderChangesTable(currentChanges);
}

/**
 * Show change detail modal
 */
function showChangeDetail(changeKey) {
    const change = currentChanges.find(c => c._key === changeKey);
    if (!change) return;

    selectedChange = change;

    const modalContent = document.getElementById('changeDetailContent');
    if (!modalContent) return;

    const riskLevel = getRiskLevel(change.riskScore);
    const riskBadgeClass = getRiskBadgeClass(riskLevel);

    modalContent.innerHTML = `
        <div class="row g-3">
            <div class="col-12">
                <h6>Object Information</h6>
                <table class="table table-sm">
                    <tr>
                        <th width="30%">Object Name:</th>
                        <td>${change.objectName}</td>
                    </tr>
                    <tr>
                        <th>Metadata Type:</th>
                        <td><span class="badge bg-secondary">${change.metadataType}</span></td>
                    </tr>
                    <tr>
                        <th>Change Type:</th>
                        <td><span class="badge ${getChangeTypeBadgeClass(change.changeType)}">${change.changeType}</span></td>
                    </tr>
                    <tr>
                        <th>Detected At:</th>
                        <td>${formatDate(change.detectedAt)}</td>
                    </tr>
                </table>
            </div>
            <div class="col-12">
                <h6>Risk Assessment</h6>
                <div class="d-flex align-items-center mb-2">
                    <span class="badge ${riskBadgeClass} me-2 fs-6">${change.riskScore || 0}/10</span>
                    <span class="text-muted">${riskLevel}</span>
                </div>
                <p class="text-muted small">
                    ${getRiskDescription(riskLevel)}
                </p>
            </div>
            <div class="col-12">
                <h6>Impact Analysis</h6>
                <div class="row g-2">
                    <div class="col-md-4">
                        <div class="card text-center">
                            <div class="card-body">
                                <h4>${change.directImpacts || 0}</h4>
                                <small class="text-muted">Direct Impacts</small>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-4">
                        <div class="card text-center">
                            <div class="card-body">
                                <h4>${change.transitiveImpacts || 0}</h4>
                                <small class="text-muted">Transitive Impacts</small>
                            </div>
                        </div>
                    </div>
                    <div class="col-md-4">
                        <div class="card text-center">
                            <div class="card-body">
                                <h4>${change.totalImpacts || 0}</h4>
                                <small class="text-muted">Total Components</small>
                            </div>
                        </div>
                    </div>
                </div>
            </div>
            ${change.affectedComponents && change.affectedComponents.length > 0 ? `
                <div class="col-12">
                    <h6>Affected Components</h6>
                    <div class="list-group">
                        ${change.affectedComponents.slice(0, 10).map(comp => `
                            <div class="list-group-item">
                                <div class="d-flex justify-content-between">
                                    <span>${comp.name}</span>
                                    <span class="badge bg-secondary">${comp.type}</span>
                                </div>
                            </div>
                        `).join('')}
                        ${change.affectedComponents.length > 10 ?
                            `<div class="list-group-item text-muted text-center">
                                <small>+ ${change.affectedComponents.length - 10} more components</small>
                            </div>` : ''}
                    </div>
                </div>
            ` : ''}
        </div>
    `;

    const modal = new bootstrap.Modal(document.getElementById('changeDetailModal'));
    modal.show();
}

/**
 * View blast radius for a change
 * Uses new Intent/Recipe architecture via /api/analytics/query
 * CACHING: Checks localStorage first, caches results for 1 hour
 */
async function viewBlastRadius(changeKey) {
    const change = currentChanges.find(c => c._key === changeKey);
    if (!change) return;

    selectedChange = change;

    // Switch to blast radius tab
    const blastRadiusTab = document.querySelector('[data-bs-target="#blastRadiusTab"]');
    if (blastRadiusTab) {
        const tab = new bootstrap.Tab(blastRadiusTab);
        tab.show();
    }

    // Check cache first
    const cached = getCachedBlast(currentOrgId, change.objectName);
    if (cached) {
        renderBlastRadiusGraph(cached);
        return; // Use cached data, no need to fetch
    }

    // Compute blast radius using new Intent/Recipe architecture
    try {
        const response = await fetch('/api/analytics/query', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                query: `/blast ${change.objectName}`,
                orgId: currentOrgId
            })
        });

        const data = await response.json();

        if (data.success && data.result) {
            const result = data.result.data || data.result;
            // New format: directDependents, transitiveDependents, affectedAutomations
            const blastData = {
                success: true,
                directDependents: result.directDependents || [],
                transitiveDependents: result.transitiveDependents || [],
                affectedAutomations: result.affectedAutomations || [],
                summary: result.summary || {}
            };

            // Cache the result
            setCachedBlast(currentOrgId, change.objectName, blastData);

            renderBlastRadiusGraph(blastData);
        }
    } catch (error) {
        console.error('Failed to compute blast radius:', error);
    }
}

/**
 * Render blast radius graph using REAL data from /blast command
 */
function renderBlastRadiusGraph(data) {
    const graphDiv = document.getElementById('impactGraph');
    const summaryDiv = document.getElementById('impactSummary');

    if (!graphDiv || !summaryDiv) return;

    const directDeps = data.directDependents || [];
    const transitiveDeps = data.transitiveDependents || [];
    const automations = data.affectedAutomations || [];

    // Group direct dependents by type using global extractCollectionName
    const byType = {};
    directDeps.forEach(dep => {
        const type = extractCollectionName(dep.type || dep._id || dep.collection);
        if (!byType[type]) byType[type] = [];
        byType[type].push(dep);
    });

    graphDiv.innerHTML = `
        <h6 class="mb-3">Impact Graph - ${selectedChange?.objectName || 'Component'}</h6>
        ${directDeps.length === 0 ? '<p class="text-muted">No dependencies found</p>' : ''}
        ${Object.entries(byType).map(([type, deps]) => `
            <div class="mb-3">
                <h6 class="text-uppercase small text-muted">${type.replace(/_/g, ' ')} <span class="badge bg-secondary">${deps.length}</span></h6>
                <div class="list-group list-group-flush">
                    ${deps.slice(0, 10).map(dep => `
                        <div class="list-group-item py-2">
                            <div class="d-flex justify-content-between align-items-center">
                                <span class="fw-bold">${dep.component || 'Unknown'}</span>
                                <span class="badge bg-info">${dep.edgeType || 'depends'}</span>
                            </div>
                        </div>
                    `).join('')}
                    ${deps.length > 10 ? `<div class="list-group-item text-muted">+${deps.length - 10} more</div>` : ''}
                </div>
            </div>
        `).join('')}
    `;

    summaryDiv.innerHTML = `
        <div class="mb-3">
            <h6>Direct Impacts</h6>
            <h3 class="text-primary">${directDeps.length}</h3>
        </div>
        <div class="mb-3">
            <h6>Transitive Impacts</h6>
            <h3 class="text-warning">${transitiveDeps.length}</h3>
        </div>
        <div class="mb-3">
            <h6>Automations</h6>
            <h3 class="text-danger">${automations.length}</h3>
        </div>
        <div>
            <h6>Total Components</h6>
            <h3 class="text-info">${directDeps.length + transitiveDeps.length}</h3>
        </div>
    `;
}

/**
 * Analyze blast radius (from modal)
 */
function analyzeBlastRadius() {
    if (selectedChange) {
        viewBlastRadius(selectedChange._key);

        // Close modal
        const modal = bootstrap.Modal.getInstance(document.getElementById('changeDetailModal'));
        if (modal) modal.hide();
    }
}

/**
 * Load AI recommendations for high-risk changes
 * Calls the AI to analyze each change and get specific recommendations
 */
async function loadRecommendations() {
    const container = document.getElementById('recommendationsContainer');
    if (!container) return;

    try {
        // Get high-risk changes
        const highRiskChanges = currentChanges.filter(c => (c.riskScore || 0) >= 7);

        if (highRiskChanges.length === 0) {
            container.innerHTML = `
                <div class="text-center text-muted py-5">
                    <i class="bi bi-check-circle fs-1 d-block mb-2 text-success"></i>
                    <h5>No High-Risk Changes</h5>
                    <p>All recent metadata changes are low to medium risk</p>
                </div>
            `;
            return;
        }

        // Show loading state
        container.innerHTML = `
            <div class="text-center py-4">
                <div class="spinner-border text-primary"></div>
                <p class="mt-2 text-muted">Generating AI recommendations...</p>
            </div>
        `;

        // Get blast radius data for each high-risk change using /blast command
        // CACHING: Uses blast cache to avoid repeated API calls
        const recommendations = await Promise.all(
            highRiskChanges.slice(0, 3).map(async (change) => {
                try {
                    // Check cache first
                    let blastData = getCachedBlast(currentOrgId, change.objectName);

                    if (!blastData) {
                        // Use /blast command to get REAL dependency data from graph
                        const response = await fetch('/api/analytics/query', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({
                                query: `/blast ${change.objectName}`,
                                orgId: currentOrgId
                            })
                        });
                        const data = await response.json();
                        const result = data.result?.data || data.result || {};

                        // Extract real blast radius data
                        blastData = {
                            directDependents: result.directDependents || [],
                            transitiveDependents: result.transitiveDependents || [],
                            affectedAutomations: result.affectedAutomations || [],
                            summary: result.summary || {}
                        };

                        // Cache the result
                        setCachedBlast(currentOrgId, change.objectName, blastData);
                    }

                    return {
                        change,
                        blastData,
                        analysis: change.analysis || {}
                    };
                } catch (err) {
                    console.error('Blast radius query failed:', err);
                    return { change, blastData: null, analysis: change.analysis || {} };
                }
            })
        );

        // Render recommendations with real blast radius data
        container.innerHTML = recommendations.map((rec, index) => {
            const change = rec.change;
            const riskLevel = getRiskLevel(change.riskScore);
            const blastData = rec.blastData;

            // Calculate totals from real blast data
            const directCount = blastData?.directDependents?.length || 0;
            const indirectCount = blastData?.transitiveDependents?.length || 0;
            const automationsCount = blastData?.affectedAutomations?.length || 0;
            const totalBlast = directCount + indirectCount;

            // Group dependents by type from real graph data using global extractCollectionName
            const dependentsByType = {};
            (blastData?.directDependents || []).forEach(dep => {
                let type = 'component';

                if (typeof dep === 'string') {
                    type = extractCollectionName(dep);
                } else if (dep._id) {
                    type = extractCollectionName(dep._id);
                } else if (dep.type) {
                    type = extractCollectionName(dep.type);
                } else if (dep.collection) {
                    type = extractCollectionName(dep.collection);
                }

                if (!dependentsByType[type]) dependentsByType[type] = 0;
                dependentsByType[type]++;
            });

            return `
                <div class="recommendation-card card mb-3">
                    <div class="card-header">
                        <div class="d-flex justify-content-between align-items-center">
                            <h6 class="mb-0">${change.objectName}</h6>
                            <span class="badge ${getRiskBadgeClass(riskLevel)}">${riskLevel} Risk (${change.riskScore?.toFixed(1)})</span>
                        </div>
                    </div>
                    <div class="card-body">
                        <div class="row mb-3">
                            <div class="col-md-6">
                                <p class="mb-1"><strong>Change:</strong> <span class="badge ${getChangeTypeBadgeClass(change.changeType)}">${change.changeType}</span> ${change.metadataType}</p>
                                <p class="mb-1"><strong>Stored Impact:</strong> ${change.totalImpacts?.toLocaleString() || 0} components</p>
                                <p class="mb-0"><strong>Modified By:</strong> ${change.lastModifiedBy || 'Unknown'}</p>
                            </div>
                            <div class="col-md-6">
                                <p class="mb-1"><strong>Graph Blast Radius:</strong></p>
                                <div class="row text-center small">
                                    <div class="col-4">
                                        <div class="fw-bold text-primary">${directCount}</div>
                                        <div class="text-muted">Direct</div>
                                    </div>
                                    <div class="col-4">
                                        <div class="fw-bold text-warning">${indirectCount}</div>
                                        <div class="text-muted">Indirect</div>
                                    </div>
                                    <div class="col-4">
                                        <div class="fw-bold text-danger">${automationsCount}</div>
                                        <div class="text-muted">Automations</div>
                                    </div>
                                </div>
                            </div>
                        </div>

                        ${Object.keys(dependentsByType).length > 0 ? `
                            <div class="alert alert-info mb-2">
                                <h6 class="alert-heading mb-2"><i class="bi bi-lightbulb"></i> Impact Insights</h6>
                                ${generateImpactInsights(dependentsByType, change, directCount, automationsCount)}
                            </div>
                        ` : ''}

                        <div class="alert alert-secondary mb-0">
                            <h6 class="alert-heading"><i class="bi bi-exclamation-triangle"></i> Recommended Actions</h6>
                            <ol class="mb-0 small">
                                ${getContextualRecommendations(change).map(r => `<li>${r}</li>`).join('')}
                            </ol>
                        </div>
                    </div>
                </div>
            `;
        }).join('');

    } catch (error) {
        console.error('Failed to load recommendations:', error);
        container.innerHTML = `<div class="alert alert-danger">Failed to load recommendations</div>`;
    }
}

/**
 * Get contextual recommendations based on change details (fallback when AI unavailable)
 */
function getContextualRecommendations(change) {
    const recommendations = [];
    const impacts = change.totalImpacts || 0;
    const analysis = change.analysis || {};

    // Base recommendations by change type
    if (change.changeType === 'Removed') {
        recommendations.push(`Verify ${impacts} dependent components have been updated or will be removed`);
        if (analysis.impactedFlows > 0) recommendations.push(`Review and update ${analysis.impactedFlows} affected Flows before deployment`);
        if (analysis.impactedApex > 0) recommendations.push(`Update ${analysis.impactedApex} Apex classes that reference this component`);
        recommendations.push('Create a rollback deployment package');
    } else if (change.changeType === 'Modified') {
        if (analysis.impactedReports > 0) recommendations.push(`Verify ${analysis.impactedReports} reports still display correct data`);
        if (analysis.impactedFlows > 0) recommendations.push(`Test ${analysis.impactedFlows} Flows that use this component`);
        recommendations.push('Test in sandbox with production data subset');
    } else if (change.changeType === 'Added') {
        recommendations.push('Configure field-level security for all profiles');
        recommendations.push('Add to relevant page layouts');
        if (impacts > 100) recommendations.push('Consider phased rollout due to broad impact');
    }

    // Impact-specific recommendations
    if (impacts >= 5000) {
        recommendations.push('CRITICAL: Schedule deployment during maintenance window');
        recommendations.push('Prepare communication plan for affected users');
    } else if (impacts >= 1000) {
        recommendations.push('HIGH PRIORITY: Coordinate with stakeholders before deployment');
    }

    return recommendations;
}

/**
 * Generate intelligent impact insights instead of raw dependency lists
 */
function generateImpactInsights(dependentsByType, change, directCount, automationsCount) {
    const insights = [];
    const summaryBadges = [];

    // Categorize dependencies
    const reportCount = dependentsByType.reports || 0;
    const flowCount = dependentsByType.flows || 0;
    const apexCount = (dependentsByType.apex_classes || 0) + (dependentsByType.apex_triggers || 0);
    const layoutCount = dependentsByType.layouts || 0;
    const validationCount = dependentsByType.validation_rules || 0;
    const fieldCount = dependentsByType.fields || 0;

    // Build summary badges (only show non-zero)
    if (reportCount > 0) summaryBadges.push(`<span class="badge bg-primary">${reportCount} Reports</span>`);
    if (flowCount > 0) summaryBadges.push(`<span class="badge bg-success">${flowCount} Flows</span>`);
    if (apexCount > 0) summaryBadges.push(`<span class="badge bg-danger">${apexCount} Apex</span>`);
    if (layoutCount > 0) summaryBadges.push(`<span class="badge bg-info">${layoutCount} Layouts</span>`);
    if (validationCount > 0) summaryBadges.push(`<span class="badge bg-warning text-dark">${validationCount} Validations</span>`);
    if (fieldCount > 0) summaryBadges.push(`<span class="badge bg-secondary">${fieldCount} Fields</span>`);

    // Add remaining types
    Object.entries(dependentsByType).forEach(([type, count]) => {
        if (!['reports', 'flows', 'apex_classes', 'apex_triggers', 'layouts', 'validation_rules', 'fields'].includes(type) && count > 0) {
            summaryBadges.push(`<span class="badge bg-light text-dark">${count} ${type.replace(/_/g, ' ')}</span>`);
        }
    });

    // Generate insights based on what's affected
    if (reportCount > 50) {
        insights.push(`<i class="bi bi-exclamation-triangle text-warning"></i> <strong>${reportCount} reports</strong> reference this field - high visibility impact. Consider notifying report owners.`);
    } else if (reportCount > 0) {
        insights.push(`<i class="bi bi-file-earmark-bar-graph"></i> ${reportCount} report${reportCount > 1 ? 's' : ''} will need review for data accuracy.`);
    }

    if (apexCount > 0) {
        insights.push(`<i class="bi bi-code-slash text-danger"></i> <strong>${apexCount} Apex class${apexCount > 1 ? 'es' : ''}</strong> may have compile errors if this ${change.changeType === 'Removed' ? 'is removed' : 'changes'}.`);
    }

    if (flowCount > 0) {
        insights.push(`<i class="bi bi-diagram-3 text-success"></i> ${flowCount} Flow${flowCount > 1 ? 's' : ''} ${change.changeType === 'Removed' ? 'will fail at runtime' : 'should be tested'}.`);
    }

    if (validationCount > 0) {
        insights.push(`<i class="bi bi-shield-check text-warning"></i> ${validationCount} validation rule${validationCount > 1 ? 's' : ''} may block record saves.`);
    }

    if (automationsCount > 5) {
        insights.push(`<i class="bi bi-lightning text-danger"></i> <strong>${automationsCount} automations</strong> affected - consider a phased rollout.`);
    }

    // Risk summary
    const totalCritical = apexCount + flowCount + validationCount;
    if (totalCritical > 10) {
        insights.unshift(`<div class="alert alert-danger py-1 px-2 mb-2"><strong>High Risk:</strong> ${totalCritical} critical components (Apex, Flows, Validations) directly depend on this.</div>`);
    }

    // If no specific insights, provide a general summary
    if (insights.length === 0 && directCount > 0) {
        insights.push(`<i class="bi bi-info-circle"></i> ${directCount} components reference this metadata. Review before deployment.`);
    }

    return `
        <div class="d-flex flex-wrap gap-1 mb-2">${summaryBadges.join('')}</div>
        <ul class="mb-0 small ps-3">
            ${insights.map(i => `<li class="mb-1">${i}</li>`).join('')}
        </ul>
    `;
}

/**
 * Simple markdown formatter for AI responses
 */
function formatMarkdownSimple(text) {
    if (!text) return '';
    return text
        .replace(/\*\*(.*?)\*\*/g, '<strong>$1</strong>')
        .replace(/\*(.*?)\*/g, '<em>$1</em>')
        .replace(/^- /gm, '• ')
        .replace(/^(\d+)\. /gm, '$1. ')
        .replace(/\n/g, '<br>');
}

/**
 * Render timeline view
 */
function renderTimeline(changes) {
    const timeline = document.getElementById('changeTimeline');
    if (!timeline) return;

    if (changes.length === 0) {
        timeline.innerHTML = `
            <div class="text-center text-muted py-5">
                <i class="bi bi-clock-history fs-1 d-block mb-2"></i>
                No changes to display
            </div>
        `;
        return;
    }

    // Group by date
    const grouped = changes.reduce((acc, change) => {
        const date = new Date(change.detectedAt).toLocaleDateString();
        if (!acc[date]) acc[date] = [];
        acc[date].push(change);
        return acc;
    }, {});

    timeline.innerHTML = Object.entries(grouped).map(([date, dateChanges]) => `
        <div class="mb-4">
            <h6 class="text-muted mb-3">${date} <span class="badge bg-secondary">${dateChanges.length} changes</span></h6>
            ${dateChanges.map(change => {
                // Parse Object.Field format
                const fullName = change.objectName || 'Unknown';
                const parts = fullName.split('.');
                const objName = parts[0] || fullName;
                const fieldName = parts.length > 1 ? parts.slice(1).join('.') : null;

                return `
                    <div class="timeline-item">
                        <div class="card mb-2">
                            <div class="card-body py-2">
                                <div class="d-flex justify-content-between align-items-center">
                                    <div>
                                        <i class="bi ${getMetadataIcon(change.metadataType)} text-muted me-2"></i>
                                        ${fieldName ? `
                                            <span class="text-muted">${objName}.</span><strong>${fieldName}</strong>
                                        ` : `
                                            <strong>${fullName}</strong>
                                        `}
                                        <span class="badge ${getChangeTypeBadgeClass(change.changeType)} ms-2">${change.changeType}</span>
                                    </div>
                                    <small class="text-muted">${new Date(change.detectedAt).toLocaleTimeString()}</small>
                                </div>
                            </div>
                        </div>
                    </div>
                `;
            }).join('')}
        </div>
    `).join('');
}

// Helper functions
function getRiskLevel(score) {
    if (score >= 8) return 'critical';
    if (score >= 6) return 'high';
    if (score >= 4) return 'medium';
    return 'low';
}

function getRiskBadgeClass(level) {
    return `risk-badge-${level}`;
}

function getChangeTypeBadgeClass(type) {
    return `change-type-badge-${type} text-white`;
}

function getMetadataIcon(type) {
    const icons = {
        'Field': 'bi-tag-fill',
        'CustomField': 'bi-tag',
        'ApexClass': 'bi-code-square',
        'Flow': 'bi-diagram-3',
        'WorkflowRule': 'bi-gear',
        'ValidationRule': 'bi-shield-check',
        'ApexTrigger': 'bi-lightning',
        'Object': 'bi-box',
        'CustomObject': 'bi-box-fill'
    };
    return icons[type] || 'bi-file-earmark';
}

function getRiskDescription(level) {
    const descriptions = {
        'critical': 'This change has a critical risk level and may cause significant disruption. Immediate review recommended.',
        'high': 'This change has high risk and should be carefully reviewed before deployment.',
        'medium': 'This change has moderate risk. Review recommended but not urgent.',
        'low': 'This change has low risk and minimal impact on the system.'
    };
    return descriptions[level] || 'Risk level unknown';
}

function formatDate(dateString) {
    if (!dateString) return 'Unknown';
    const date = new Date(dateString);
    return date.toLocaleString();
}

function updateLoadingState(isLoading) {
    // Could add loading spinners here
}

function showError(message) {
    alert(message);
}

// ============================================
// HYPOTHETICAL ANALYSIS FUNCTIONS
// ============================================

let scenarios = [];
let scenarioCounter = 0;

/**
 * Add a new hypothetical scenario
 */
async function addScenario() {
    if (scenarios.length >= 5) {
        alert('Maximum 5 scenarios allowed');
        return;
    }

    scenarioCounter++;
    const scenarioId = `scenario_${scenarioCounter}`;

    // Fetch objects for dropdown
    const objects = await fetchObjects();

    const scenario = {
        id: scenarioId,
        object: '',
        field: '',
        changeType: 'remove',
        fields: []
    };

    scenarios.push(scenario);

    renderScenarios(objects);
    updateAnalyzeButton();
}

/**
 * Remove a scenario
 */
function removeScenario(scenarioId) {
    scenarios = scenarios.filter(s => s.id !== scenarioId);
    renderScenarios();
    updateAnalyzeButton();
}

/**
 * Render all scenarios
 */
async function renderScenarios(objects = null) {
    if (!objects) {
        objects = await fetchObjects();
    }

    const container = document.getElementById('scenariosList');
    if (scenarios.length === 0) {
        container.innerHTML = '<p class="text-muted small text-center">No scenarios yet</p>';
        return;
    }

    container.innerHTML = scenarios.map((scenario, index) => `
        <div class="card mb-2" id="${scenario.id}">
            <div class="card-body p-2">
                <div class="d-flex justify-content-between align-items-start mb-2">
                    <strong class="small">Scenario ${index + 1}</strong>
                    <button class="btn btn-sm btn-link text-danger p-0" onclick="removeScenario('${scenario.id}')">
                        <i class="bi bi-x-circle"></i>
                    </button>
                </div>

                <select class="form-select form-select-sm mb-2" onchange="onObjectChange('${scenario.id}', this.value)">
                    <option value="">Select Object...</option>
                    ${objects.map(obj => `<option value="${obj}" ${scenario.object === obj ? 'selected' : ''}>${obj}</option>`).join('')}
                </select>

                <select class="form-select form-select-sm mb-2" id="field_${scenario.id}"
                        ${!scenario.object ? 'disabled' : ''}
                        onchange="updateScenarioField('${scenario.id}', this.value)">
                    <option value="">Select Field...</option>
                    ${(scenario.fields || []).map(field => `<option value="${field.name}" ${scenario.field === field.name ? 'selected' : ''}>${field.label || field.name}</option>`).join('')}
                </select>

                <select class="form-select form-select-sm" onchange="updateScenarioChangeType('${scenario.id}', this.value)">
                    <option value="remove" ${scenario.changeType === 'remove' ? 'selected' : ''}>❌ Remove Field</option>
                    <option value="required" ${scenario.changeType === 'required' ? 'selected' : ''}>⚠️ Make Required</option>
                    <option value="modify" ${scenario.changeType === 'modify' ? 'selected' : ''}>✏️ Modify Formula</option>
                    <option value="add" ${scenario.changeType === 'add' ? 'selected' : ''}>➕ Add Field</option>
                </select>
            </div>
        </div>
    `).join('');

    // Update Add button state
    const addBtn = document.getElementById('addScenarioBtn');
    addBtn.disabled = scenarios.length >= 5;
}

/**
 * Fetch objects from metadata
 */
async function fetchObjects() {
    try {
        const response = await fetch(`/api/metadata/${currentOrgId}/objects`);
        if (!response.ok) {
            // Fallback to common objects
            return ['Account', 'Contact', 'Lead', 'Opportunity', 'Case', 'Task', 'Event'];
        }
        const data = await response.json();
        return data.objects || [];
    } catch (error) {
        console.error('Failed to fetch objects:', error);
        return ['Account', 'Contact', 'Lead', 'Opportunity', 'Case', 'Task', 'Event'];
    }
}

/**
 * Handle object selection change
 */
async function onObjectChange(scenarioId, objectName) {
    console.log('onObjectChange called:', { scenarioId, objectName });
    const scenario = scenarios.find(s => s.id === scenarioId);
    if (!scenario) {
        console.error('Scenario not found:', scenarioId);
        return;
    }

    scenario.object = objectName;
    scenario.field = '';

    if (!objectName) {
        scenario.fields = [];
        const fieldSelect = document.getElementById(`field_${scenarioId}`);
        fieldSelect.disabled = true;
        fieldSelect.innerHTML = '<option value="">Select Field...</option>';
        updateAnalyzeButton();
        return;
    }

    // Fetch fields for this object
    try {
        console.log(`Fetching fields for ${objectName}...`);
        const response = await fetch(`/api/metadata/${currentOrgId}/objects/${objectName}/fields`);
        const data = await response.json();
        scenario.fields = data.fields || [];
        console.log(`Fetched ${scenario.fields.length} fields for ${objectName}`);

        // Re-render to show the populated fields
        await renderScenarios();
    } catch (error) {
        console.error('Failed to fetch fields:', error);
        scenario.fields = [];
    }

    updateAnalyzeButton();
}

/**
 * Update scenario field
 */
function updateScenarioField(scenarioId, fieldName) {
    console.log('updateScenarioField called:', { scenarioId, fieldName });
    const scenario = scenarios.find(s => s.id === scenarioId);
    if (scenario) {
        scenario.field = fieldName;
        console.log('Field updated in scenario:', scenario);
    } else {
        console.error('Scenario not found:', scenarioId);
    }
    updateAnalyzeButton();
}

/**
 * Update scenario change type
 */
function updateScenarioChangeType(scenarioId, changeType) {
    const scenario = scenarios.find(s => s.id === scenarioId);
    if (scenario) {
        scenario.changeType = changeType;
    }
}

/**
 * Update analyze button state
 */
function updateAnalyzeButton() {
    const analyzeBtn = document.getElementById('analyzeBtn');
    const validScenarios = scenarios.filter(s => s.object && s.field);
    console.log('updateAnalyzeButton:', {
        totalScenarios: scenarios.length,
        validScenarios: validScenarios.length,
        scenarios: scenarios.map(s => ({ id: s.id, object: s.object, field: s.field }))
    });
    analyzeBtn.disabled = validScenarios.length === 0;
    console.log('Analyze button disabled:', analyzeBtn.disabled);
}

/**
 * Analyze all hypothetical scenarios using REAL blast radius data
 * Uses /blast command to trigger blast-radius recipe which queries actual dependency graph
 * CACHING: Uses blast cache to avoid repeated API calls
 */
async function analyzeHypotheticals() {
    const validScenarios = scenarios.filter(s => s.object && s.field);

    if (validScenarios.length === 0) {
        alert('Please configure at least one complete scenario');
        return;
    }

    const resultsContainer = document.getElementById('hypotheticalResults');

    // Check if ALL scenarios are cached - if so, skip loading spinner
    const allCached = validScenarios.every(s => getCachedBlast(currentOrgId, `${s.object}.${s.field}`));
    if (!allCached) {
        resultsContainer.innerHTML = '<div class="text-center py-4"><div class="spinner-border text-primary"></div><p class="mt-2">Querying dependency graph...</p></div>';
    }

    try {
        // Process each scenario - use /blast command to get REAL blast radius from graph
        // CACHING: Check cache first for each component
        const results = await Promise.all(validScenarios.map(async (scenario) => {
            const component = `${scenario.object}.${scenario.field}`;

            try {
                // Check cache first
                let result = getCachedBlast(currentOrgId, component);

                if (!result) {
                    // Use /blast command - triggers blast-radius recipe with real graph data
                    const response = await fetch('/api/analytics/query', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({
                            query: `/blast ${component}`,
                            orgId: currentOrgId
                        })
                    });

                    const data = await response.json();
                    console.log('Blast radius response for', component, data);

                    // Extract blast radius data
                    result = data.result?.data || data.result || {};

                    // Cache the result (normalize format)
                    const blastData = {
                        directDependents: result.directDependents || [],
                        transitiveDependents: result.transitiveDependents || [],
                        affectedAutomations: result.affectedAutomations || [],
                        summary: result.summary || {}
                    };
                    setCachedBlast(currentOrgId, component, blastData);
                    result = blastData;
                }

                return {
                    object: scenario.object,
                    field: scenario.field,
                    changeType: scenario.changeType,
                    component: component,
                    blastRadius: {
                        direct: result.directDependents?.length || result.summary?.directDependents || 0,
                        indirect: result.transitiveDependents?.length || result.summary?.indirectDependents || 0,
                        total: (result.directDependents?.length || 0) + (result.transitiveDependents?.length || 0) || result.summary?.directDependents || 0,
                        automations: result.affectedAutomations?.length || result.summary?.automationsAffected || 0
                    },
                    dependents: result.directDependents || [],
                    automations: result.affectedAutomations || [],
                    riskAssessment: result.riskAssessment,
                    rawResult: result
                };
            } catch (err) {
                console.error(`Blast radius query failed for ${component}:`, err);
                return {
                    object: scenario.object,
                    field: scenario.field,
                    changeType: scenario.changeType,
                    component: component,
                    error: err.message,
                    blastRadius: { direct: 0, indirect: 0, total: 0, automations: 0 }
                };
            }
        }));

        renderScenarioResults(results);

    } catch (error) {
        console.error('Hypothetical analysis failed:', error);
        resultsContainer.innerHTML = `
            <div class="alert alert-danger">
                <i class="bi bi-exclamation-triangle"></i> ${error.message}
            </div>
        `;
    }
}

/**
 * Render scenario analysis results with REAL blast radius data
 */
function renderScenarioResults(results) {
    const container = document.getElementById('hypotheticalResults');

    const html = results.map((result, index) => {
        const changeVerb = {
            'remove': 'Removing',
            'required': 'Making required',
            'modify': 'Modifying',
            'add': 'Adding'
        }[result.changeType] || result.changeType;

        const riskLevel = result.blastRadius.total >= 1000 ? 'Critical' :
                          result.blastRadius.total >= 100 ? 'High' :
                          result.blastRadius.total >= 10 ? 'Medium' : 'Low';

        const riskClass = riskLevel === 'Critical' ? 'danger' :
                          riskLevel === 'High' ? 'warning' :
                          riskLevel === 'Medium' ? 'info' : 'success';

        // Group dependents by type using global extractCollectionName
        const dependentsByType = {};
        (result.dependents || []).forEach(dep => {
            const type = extractCollectionName(dep.type || dep._id || dep.collection);
            if (!dependentsByType[type]) dependentsByType[type] = [];
            dependentsByType[type].push(dep);
        });

        return `
            <div class="card mb-3 border-${riskClass}">
                <div class="card-header bg-${riskClass} text-white">
                    <div class="d-flex justify-content-between align-items-center">
                        <strong>${changeVerb} ${result.component}</strong>
                        <span class="badge bg-white text-${riskClass}">${riskLevel} Risk</span>
                    </div>
                </div>
                <div class="card-body">
                    ${result.error ? `
                        <div class="alert alert-warning">
                            <i class="bi bi-exclamation-triangle"></i> ${result.error}
                        </div>
                    ` : `
                        <!-- Impact Summary -->
                        <div class="row mb-3">
                            <div class="col-3 text-center">
                                <div class="fs-3 fw-bold text-${riskClass}">${result.blastRadius.direct}</div>
                                <small class="text-muted">Direct</small>
                            </div>
                            <div class="col-3 text-center">
                                <div class="fs-3 fw-bold text-${riskClass}">${result.blastRadius.indirect}</div>
                                <small class="text-muted">Indirect</small>
                            </div>
                            <div class="col-3 text-center">
                                <div class="fs-3 fw-bold text-${riskClass}">${result.blastRadius.total}</div>
                                <small class="text-muted">Total</small>
                            </div>
                            <div class="col-3 text-center">
                                <div class="fs-3 fw-bold text-warning">${result.blastRadius.automations}</div>
                                <small class="text-muted">Automations</small>
                            </div>
                        </div>

                        ${Object.keys(dependentsByType).length > 0 ? `
                            <!-- Dependents by Type -->
                            <h6 class="mb-2">Affected Components:</h6>
                            <div class="row">
                                ${Object.entries(dependentsByType).slice(0, 4).map(([type, deps]) => `
                                    <div class="col-md-6 mb-2">
                                        <div class="card bg-light">
                                            <div class="card-body py-2 px-3">
                                                <strong class="small text-uppercase">${type.replace(/_/g, ' ')}</strong>
                                                <span class="badge bg-secondary float-end">${deps.length}</span>
                                                <div class="small text-muted mt-1">
                                                    ${deps.slice(0, 3).map(d => d.component || d.name || 'Unknown').join(', ')}
                                                    ${deps.length > 3 ? ` +${deps.length - 3} more` : ''}
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                `).join('')}
                            </div>
                        ` : `
                            <div class="text-muted text-center py-3">
                                <i class="bi bi-check-circle text-success fs-4"></i>
                                <p class="mb-0 mt-2">No dependencies found in graph</p>
                            </div>
                        `}

                        ${result.automations?.length > 0 ? `
                            <h6 class="mt-3 mb-2"><i class="bi bi-gear text-warning"></i> Affected Automations:</h6>
                            <ul class="list-group list-group-flush">
                                ${result.automations.slice(0, 5).map(a => `
                                    <li class="list-group-item py-1 px-2 small">
                                        <span class="badge bg-secondary me-2">${a.type || 'Flow'}</span>
                                        ${a.name || a.component || 'Unknown'}
                                    </li>
                                `).join('')}
                                ${result.automations.length > 5 ? `
                                    <li class="list-group-item py-1 px-2 small text-muted">
                                        +${result.automations.length - 5} more automations
                                    </li>
                                ` : ''}
                            </ul>
                        ` : ''}
                    `}
                </div>
            </div>
        `;
    }).join('');

    container.innerHTML = html || '<div class="text-muted text-center py-4">No results</div>';
}

/**
 * Legacy fallback for single scenario analysis
 */
async function analyzeSingleScenarioLegacy(scenario) {
    const response = await fetch(`/api/metadata-change/hypothetical-analysis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            orgId: currentOrgId,
            scenarios: [scenario]
        })
    });

    const data = await response.json();
    if (data.success && data.results && data.results[0]) {
        return {
            object: scenario.object,
            field: scenario.field,
            changeType: scenario.changeType,
            legacyResult: data.results[0]
        };
    }
    throw new Error('Legacy analysis failed');
}

/**
 * Render hypothetical analysis results
 */
function renderHypotheticalResults(results) {
    const container = document.getElementById('hypotheticalResults');

    const html = `
        <div class="accordion" id="resultsAccordion">
            ${results.map((result, index) => `
                <div class="accordion-item">
                    <h2 class="accordion-header">
                        <button class="accordion-button ${index !== 0 ? 'collapsed' : ''}" type="button" data-bs-toggle="collapse" data-bs-target="#result${index}">
                            <div class="d-flex w-100 justify-content-between align-items-center pe-3">
                                <span>
                                    ${getChangeTypeIcon(result.changeType)}
                                    <strong>${result.object}.${result.field}</strong>
                                </span>
                                <span class="badge ${getRiskBadgeClass(result.blastRadius.riskLevel)} ms-2">
                                    Blast Radius: ${result.blastRadius.total}
                                </span>
                            </div>
                        </button>
                    </h2>
                    <div id="result${index}" class="accordion-collapse collapse ${index === 0 ? 'show' : ''}" data-bs-parent="#resultsAccordion">
                        <div class="accordion-body">
                            <div class="row g-3">
                                <div class="col-md-6">
                                    <h6><i class="bi bi-diagram-3"></i> Impact Breakdown</h6>
                                    <ul class="list-group list-group-sm">
                                        <li class="list-group-item d-flex justify-content-between">
                                            <span>Direct Dependencies</span>
                                            <span class="badge bg-primary">${result.blastRadius.direct || 0}</span>
                                        </li>
                                        <li class="list-group-item d-flex justify-content-between">
                                            <span>Transitive Dependencies</span>
                                            <span class="badge bg-info">${result.blastRadius.transitive || 0}</span>
                                        </li>
                                        <li class="list-group-item d-flex justify-content-between">
                                            <span>Total Affected</span>
                                            <span class="badge bg-warning">${result.blastRadius.total || 0}</span>
                                        </li>
                                    </ul>
                                </div>
                                <div class="col-md-6">
                                    <h6><i class="bi bi-exclamation-triangle"></i> Risk Assessment</h6>
                                    <div class="alert alert-${getRiskAlertClass(result.blastRadius.riskLevel)}">
                                        <strong>${result.blastRadius.riskLevel} Risk</strong>
                                        <p class="mb-0 small">${getRiskDescription(result.blastRadius.riskLevel)}</p>
                                    </div>
                                </div>
                                <div class="col-12">
                                    <h6><i class="bi bi-lightbulb"></i> AI Recommendations</h6>
                                    ${renderRecommendations(result.recommendations)}
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            `).join('')}
        </div>
    `;

    container.innerHTML = html;
}

/**
 * Get change type icon
 */
function getChangeTypeIcon(changeType) {
    const icons = {
        remove: '❌',
        required: '⚠️',
        modify: '✏️',
        add: '➕'
    };
    return icons[changeType] || '📝';
}

/**
 * Get risk alert class
 */
function getRiskAlertClass(riskLevel) {
    const classes = {
        Critical: 'danger',
        High: 'warning',
        Medium: 'info',
        Low: 'success'
    };
    return classes[riskLevel] || 'secondary';
}

/**
 * Render recommendations
 */
function renderRecommendations(recommendations) {
    if (!recommendations || recommendations.length === 0) {
        return '<p class="text-muted small">No specific recommendations</p>';
    }

    return `
        <ol class="list-group list-group-numbered">
            ${recommendations.map(rec => `
                <li class="list-group-item">${rec}</li>
            `).join('')}
        </ol>
    `;
}

/**
 * Render enhanced hypothetical results using the shared smartRender from metadata-analytics.js
 * Pattern: Scenario builder (static UI) → Facade API → smartRender (data-driven)
 */
function renderHypotheticalResultsEnhanced(results) {
    const container = document.getElementById('hypotheticalResults');

    // Build accordion with each scenario result rendered by smartRender
    const html = `
        <div class="accordion" id="resultsAccordion">
            ${results.map((result, index) => {
                const data = result.recipeResult?.data || result.recipeResult || result.legacyResult || {};
                const uiConfig = result.recipeResult?.uiConfig;

                // Get summary for header
                const totalRefs = data.totalReferences || 0;
                const riskLevel = data.blastRadius?.level || 'low';

                return `
                    <div class="accordion-item">
                        <h2 class="accordion-header">
                            <button class="accordion-button ${index !== 0 ? 'collapsed' : ''}" type="button"
                                    data-bs-toggle="collapse" data-bs-target="#result${index}">
                                <div class="d-flex w-100 justify-content-between align-items-center pe-3">
                                    <span>
                                        ${getChangeTypeIcon(result.changeType)}
                                        <strong>${result.object}.${result.field}</strong>
                                    </span>
                                    <span class="badge ${getRiskBadgeClass(riskLevel)} ms-2">
                                        ${totalRefs} references · ${riskLevel.toUpperCase()} risk
                                    </span>
                                </div>
                            </button>
                        </h2>
                        <div id="result${index}" class="accordion-collapse collapse ${index === 0 ? 'show' : ''}"
                             data-bs-parent="#resultsAccordion">
                            <div class="accordion-body hypothetical-result-body" id="resultBody${index}">
                                <!-- Will be rendered by smartRender -->
                            </div>
                        </div>
                    </div>
                `;
            }).join('')}
        </div>
    `;

    container.innerHTML = html;

    // Now render each result body using smartRender (from metadata-analytics.js)
    results.forEach((result, index) => {
        const bodyEl = document.getElementById(`resultBody${index}`);
        if (bodyEl && typeof smartRender === 'function') {
            const data = result.recipeResult?.data || result.recipeResult || result.legacyResult || {};
            const uiConfig = result.recipeResult?.uiConfig;

            // Use renderUIConfigResponse if uiConfig has sections, otherwise smartRender
            if (uiConfig && uiConfig.sections && typeof renderUIConfigResponse === 'function') {
                renderUIConfigResponse(bodyEl, uiConfig, data);
            } else {
                bodyEl.innerHTML = smartRender(data);
            }
        } else {
            // Fallback if smartRender not available
            const bodyEl = document.getElementById(`resultBody${index}`);
            if (bodyEl) {
                bodyEl.innerHTML = `<pre>${JSON.stringify(result.recipeResult?.data || result, null, 2)}</pre>`;
            }
        }
    });
}

/**
 * Render a single recipe-based result
 */
function renderRecipeResult(result, index) {
    const data = result.recipeResult?.data || result.recipeResult || {};
    const references = data.references || {};
    const analysis = data.analysis || {};
    const remediation = data.remediationPlan || {};
    const blastRadius = data.blastRadius || { score: 0 };

    // Count all references
    const totalRefs = (references.workflows?.length || 0) +
                      (references.flows?.length || 0) +
                      (references.validationRules?.length || 0) +
                      (references.apex?.length || 0) +
                      (references.triggers?.length || 0);

    const riskLevel = blastRadius.score >= 0.7 ? 'Critical' :
                      blastRadius.score >= 0.5 ? 'High' :
                      blastRadius.score >= 0.3 ? 'Medium' : 'Low';

    return `
        <div class="accordion-item">
            <h2 class="accordion-header">
                <button class="accordion-button ${index !== 0 ? 'collapsed' : ''}" type="button" data-bs-toggle="collapse" data-bs-target="#result${index}">
                    <div class="d-flex w-100 justify-content-between align-items-center pe-3">
                        <span>
                            ${getChangeTypeIcon(result.changeType)}
                            <strong>${result.object}.${result.field}</strong>
                        </span>
                        <span class="badge ${getRiskBadgeClass(riskLevel.toLowerCase())} ms-2">
                            ${totalRefs} references found
                        </span>
                    </div>
                </button>
            </h2>
            <div id="result${index}" class="accordion-collapse collapse ${index === 0 ? 'show' : ''}" data-bs-parent="#resultsAccordion">
                <div class="accordion-body">
                    <div class="row g-3">
                        <!-- References by Type -->
                        <div class="col-md-6">
                            <h6><i class="bi bi-diagram-3"></i> Impact Breakdown</h6>
                            <ul class="list-group list-group-sm">
                                <li class="list-group-item d-flex justify-content-between">
                                    <span><i class="bi bi-gear"></i> Workflows</span>
                                    <span class="badge bg-warning">${references.workflows?.length || 0}</span>
                                </li>
                                <li class="list-group-item d-flex justify-content-between">
                                    <span><i class="bi bi-diagram-3"></i> Flows</span>
                                    <span class="badge bg-info">${references.flows?.length || 0}</span>
                                </li>
                                <li class="list-group-item d-flex justify-content-between">
                                    <span><i class="bi bi-shield-check"></i> Validation Rules</span>
                                    <span class="badge bg-secondary">${references.validationRules?.length || 0}</span>
                                </li>
                                <li class="list-group-item d-flex justify-content-between">
                                    <span><i class="bi bi-code-square"></i> Apex Classes</span>
                                    <span class="badge bg-danger">${references.apex?.length || 0}</span>
                                </li>
                                <li class="list-group-item d-flex justify-content-between">
                                    <span><i class="bi bi-lightning"></i> Triggers</span>
                                    <span class="badge bg-danger">${references.triggers?.length || 0}</span>
                                </li>
                                <li class="list-group-item d-flex justify-content-between">
                                    <span><i class="bi bi-key"></i> Permissions</span>
                                    <span class="badge bg-primary">${references.permissions?.length || 0}</span>
                                </li>
                            </ul>
                        </div>

                        <!-- Risk Assessment -->
                        <div class="col-md-6">
                            <h6><i class="bi bi-exclamation-triangle"></i> Risk Assessment</h6>
                            <div class="alert alert-${getRiskAlertClass(riskLevel)}">
                                <strong>${riskLevel} Risk</strong>
                                <p class="mb-0 small">${getRiskDescription(riskLevel.toLowerCase())}</p>
                            </div>
                            <div class="mt-2">
                                <small class="text-muted">Blast Radius Score: ${Math.round((blastRadius.score || 0) * 100)}%</small>
                            </div>
                        </div>

                        <!-- AI Analysis -->
                        ${analysis.analysis || analysis.response ? `
                            <div class="col-12">
                                <h6><i class="bi bi-robot"></i> AI Analysis</h6>
                                <div class="card bg-light">
                                    <div class="card-body">
                                        <pre class="mb-0" style="white-space: pre-wrap; font-size: 0.85em;">${escapeHtml(analysis.analysis || analysis.response || JSON.stringify(analysis, null, 2))}</pre>
                                    </div>
                                </div>
                            </div>
                        ` : ''}

                        <!-- Remediation Plan -->
                        ${remediation.recommendations || remediation.response ? `
                            <div class="col-12">
                                <h6><i class="bi bi-clipboard-check"></i> Remediation Plan</h6>
                                <div class="card border-success">
                                    <div class="card-body">
                                        ${Array.isArray(remediation.recommendations) ? `
                                            <ol class="mb-0">
                                                ${remediation.recommendations.map(rec => `<li>${escapeHtml(rec)}</li>`).join('')}
                                            </ol>
                                        ` : `<pre class="mb-0" style="white-space: pre-wrap; font-size: 0.85em;">${escapeHtml(remediation.response || JSON.stringify(remediation, null, 2))}</pre>`}
                                    </div>
                                </div>
                            </div>
                        ` : ''}

                        <!-- Detailed References (collapsible) -->
                        ${totalRefs > 0 ? `
                            <div class="col-12">
                                <details>
                                    <summary class="fw-bold mb-2 cursor-pointer">
                                        <i class="bi bi-list-ul"></i> View All ${totalRefs} References
                                    </summary>
                                    <div class="table-responsive">
                                        <table class="table table-sm table-striped">
                                            <thead>
                                                <tr>
                                                    <th>Type</th>
                                                    <th>Name</th>
                                                    <th>Status</th>
                                                    <th>Severity</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                ${renderReferenceRows(references)}
                                            </tbody>
                                        </table>
                                    </div>
                                </details>
                            </div>
                        ` : ''}
                    </div>
                </div>
            </div>
        </div>
    `;
}

/**
 * Render reference rows for the table
 */
function renderReferenceRows(references) {
    const rows = [];

    const addRows = (items, type) => {
        (items || []).forEach(item => {
            rows.push(`
                <tr>
                    <td><span class="badge bg-secondary">${type}</span></td>
                    <td>${escapeHtml(item.name || item.fullName || 'Unknown')}</td>
                    <td>${item.active !== undefined ? (item.active ? '✅ Active' : '❌ Inactive') : '-'}</td>
                    <td><span class="badge ${getSeverityBadge(item.severity)}">${item.severity || 'unknown'}</span></td>
                </tr>
            `);
        });
    };

    addRows(references.workflows, 'Workflow');
    addRows(references.flows, 'Flow');
    addRows(references.validationRules, 'Validation');
    addRows(references.apex, 'Apex');
    addRows(references.triggers, 'Trigger');
    addRows(references.permissions, 'Permission');

    return rows.join('');
}

/**
 * Get severity badge class
 */
function getSeverityBadge(severity) {
    const badges = {
        'critical': 'bg-danger',
        'high': 'bg-warning text-dark',
        'medium': 'bg-info',
        'low': 'bg-success'
    };
    return badges[severity?.toLowerCase()] || 'bg-secondary';
}

/**
 * Render a legacy result (fallback)
 */
function renderLegacyResult(result, index) {
    const legacy = result.legacyResult;
    const riskLevel = legacy.blastRadius?.riskLevel || 'Unknown';

    return `
        <div class="accordion-item">
            <h2 class="accordion-header">
                <button class="accordion-button ${index !== 0 ? 'collapsed' : ''}" type="button" data-bs-toggle="collapse" data-bs-target="#result${index}">
                    <div class="d-flex w-100 justify-content-between align-items-center pe-3">
                        <span>
                            ${getChangeTypeIcon(result.changeType)}
                            <strong>${result.object}.${result.field}</strong>
                            <small class="text-muted ms-2">(legacy analysis)</small>
                        </span>
                        <span class="badge ${getRiskBadgeClass(riskLevel.toLowerCase())} ms-2">
                            Blast Radius: ${legacy.blastRadius?.total || 0}
                        </span>
                    </div>
                </button>
            </h2>
            <div id="result${index}" class="accordion-collapse collapse ${index === 0 ? 'show' : ''}" data-bs-parent="#resultsAccordion">
                <div class="accordion-body">
                    <div class="row g-3">
                        <div class="col-md-6">
                            <h6><i class="bi bi-diagram-3"></i> Impact Breakdown</h6>
                            <ul class="list-group list-group-sm">
                                <li class="list-group-item d-flex justify-content-between">
                                    <span>Direct Dependencies</span>
                                    <span class="badge bg-primary">${legacy.blastRadius?.direct || 0}</span>
                                </li>
                                <li class="list-group-item d-flex justify-content-between">
                                    <span>Transitive Dependencies</span>
                                    <span class="badge bg-info">${legacy.blastRadius?.transitive || 0}</span>
                                </li>
                                <li class="list-group-item d-flex justify-content-between">
                                    <span>Total Affected</span>
                                    <span class="badge bg-warning">${legacy.blastRadius?.total || 0}</span>
                                </li>
                            </ul>
                        </div>
                        <div class="col-md-6">
                            <h6><i class="bi bi-exclamation-triangle"></i> Risk Assessment</h6>
                            <div class="alert alert-${getRiskAlertClass(riskLevel)}">
                                <strong>${riskLevel} Risk</strong>
                                <p class="mb-0 small">${getRiskDescription(riskLevel.toLowerCase())}</p>
                            </div>
                        </div>
                        <div class="col-12">
                            <h6><i class="bi bi-lightbulb"></i> Recommendations</h6>
                            ${renderRecommendations(legacy.recommendations)}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `;
}

/**
 * Escape HTML to prevent XSS
 */
function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

// ============================================
// HYPOTHETICAL AI QUERY FUNCTIONS
// ============================================

/**
 * Initialize hypothetical query input with event listeners
 */
function initHypoQueryInput() {
    const input = document.getElementById('hypoQueryInput');
    if (!input) return;

    // Enter to submit
    input.addEventListener('keypress', (e) => {
        if (e.key === 'Enter') {
            e.preventDefault();
            executeHypoQuery();
        }
    });

    // Show command dropdown when typing /
    input.addEventListener('input', (e) => {
        handleHypoInputChange(e.target.value);
    });

    // Hide dropdown on click outside
    document.addEventListener('click', (e) => {
        if (!e.target.closest('.smart-input-container')) {
            hideHypoDropdown();
        }
    });
}

/**
 * Load available slash commands from API
 * CACHING: Caches intents for 24 hours (rarely change)
 */
async function loadHypoCommands() {
    // Check cache first
    const cached = getCachedIntents();
    if (cached) {
        hypoCommands = cached;
        return;
    }

    try {
        const response = await fetch('/api/analytics/intents');
        const data = await response.json();
        if (data.success && data.intents) {
            hypoCommands = data.intents
                .filter(i => i.triggers?.some(t => t.startsWith('/')))
                .map(i => ({
                    command: i.triggers.find(t => t.startsWith('/')),
                    description: i.description || i.id,
                    id: i.id
                }));

            // Cache the processed commands
            setCachedIntents(hypoCommands);
        }
    } catch (e) {
        console.error('Failed to load commands:', e);
    }
}

/**
 * Handle input change - show/hide command dropdown
 */
function handleHypoInputChange(value) {
    const dropdown = document.getElementById('hypoCommandDropdown');
    if (!dropdown) return;

    if (value.startsWith('/')) {
        const term = value.toLowerCase();
        const filtered = hypoCommands.filter(c =>
            c.command.toLowerCase().includes(term) ||
            c.description.toLowerCase().includes(term)
        );
        if (filtered.length > 0) {
            showHypoDropdown(filtered);
        } else {
            hideHypoDropdown();
        }
    } else {
        hideHypoDropdown();
    }
}

/**
 * Show command dropdown
 */
function showHypoDropdown(commands) {
    const dropdown = document.getElementById('hypoCommandDropdown');
    if (!dropdown) return;

    dropdown.innerHTML = commands.map(c => `
        <div class="cmd-item" onclick="selectHypoCommand('${c.command}')">
            <code>${c.command}</code>
            <span class="cmd-desc">${c.description}</span>
        </div>
    `).join('');
    dropdown.classList.add('show');
}

/**
 * Hide command dropdown
 */
function hideHypoDropdown() {
    const dropdown = document.getElementById('hypoCommandDropdown');
    if (dropdown) dropdown.classList.remove('show');
}

/**
 * Select command from dropdown
 */
function selectHypoCommand(cmd) {
    const input = document.getElementById('hypoQueryInput');
    if (input) {
        input.value = cmd + ' ';
        hideHypoDropdown();
        input.focus();
    }
}

/**
 * Set query in input (from suggestion chips)
 */
function setHypoQuery(query) {
    const input = document.getElementById('hypoQueryInput');
    if (input) {
        input.value = query;
        executeHypoQuery();
    }
}

/**
 * Execute hypothetical query via /api/analytics/query
 * CACHING: Caches query results for 30 minutes
 */
async function executeHypoQuery() {
    const input = document.getElementById('hypoQueryInput');
    const query = input?.value?.trim();
    if (!query) return;

    const resultsSection = document.getElementById('hypoResultsSection');
    const resultsBody = document.getElementById('hypoResultsBody');
    const resultsTitle = document.getElementById('hypoResultsTitle');
    const durationBadge = document.getElementById('hypoResultsDuration');

    resultsSection.style.display = 'block';
    resultsTitle.textContent = query.startsWith('/') ? query : `"${query.substring(0, 40)}..."`;

    // Check cache first
    const cached = getCachedQuery(currentOrgId, query);
    if (cached) {
        durationBadge.textContent = 'cached';
        renderHypoResults(cached);
        resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
    }

    // Show loading state
    resultsBody.innerHTML = `
        <div class="text-center py-5">
            <div class="spinner-border text-light" role="status"></div>
            <p class="mt-3" style="color: rgba(255,255,255,0.7);">Analyzing impact...</p>
        </div>
    `;

    const startTime = performance.now();

    try {
        const response = await fetch('/api/analytics/query', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query, orgId: currentOrgId })
        });

        const data = await response.json();
        const duration = Math.round(performance.now() - startTime);
        durationBadge.textContent = `${duration}ms`;

        if (data.success) {
            const resultData = data.result?.data || data.result || data;

            // Cache the result
            setCachedQuery(currentOrgId, query, resultData);

            renderHypoResults(resultData);
        } else {
            resultsBody.innerHTML = `
                <div class="alert alert-danger">
                    <i class="bi bi-exclamation-triangle"></i> ${data.error || 'Query failed'}
                </div>
            `;
        }
    } catch (e) {
        console.error('Hypo query error:', e);
        resultsBody.innerHTML = `
            <div class="alert alert-danger">
                <i class="bi bi-wifi-off"></i> Connection error: ${e.message}
            </div>
        `;
    }

    // Scroll to results
    resultsSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

/**
 * Render hypothetical query results using smartRender from metadata-analytics.js
 */
function renderHypoResults(data) {
    const resultsBody = document.getElementById('hypoResultsBody');
    if (!resultsBody) return;

    // Use smartRender if available (from metadata-analytics.js)
    if (typeof smartRender === 'function') {
        resultsBody.innerHTML = smartRender(data);
    } else {
        // Fallback - render as formatted JSON or simple display
        resultsBody.innerHTML = renderHypoFallback(data);
    }
}

/**
 * Fallback renderer if smartRender not available
 */
function renderHypoFallback(data) {
    if (!data) return '<p style="color:rgba(255,255,255,0.6);">No results</p>';

    // Try to extract meaningful info
    let html = '';

    // Stats/counts
    const statKeys = Object.keys(data).filter(k =>
        typeof data[k] === 'number' || (typeof data[k] === 'string' && !k.startsWith('_'))
    );
    if (statKeys.length > 0) {
        html += '<div class="stat-grid">';
        statKeys.slice(0, 6).forEach(k => {
            html += `
                <div class="stat-card">
                    <div class="stat-value">${typeof data[k] === 'number' ? data[k].toLocaleString() : data[k]}</div>
                    <div class="stat-label">${k.replace(/([A-Z])/g, ' $1').replace(/[_-]/g, ' ')}</div>
                </div>
            `;
        });
        html += '</div>';
    }

    // Arrays
    Object.keys(data).forEach(k => {
        if (Array.isArray(data[k]) && data[k].length > 0) {
            html += `<h5 style="margin-top:20px;color:rgba(255,255,255,0.8);">${k}</h5>`;
            html += '<ul style="color:rgba(255,255,255,0.9);">';
            data[k].slice(0, 10).forEach(item => {
                const label = typeof item === 'object' ? (item.name || item.fullName || JSON.stringify(item)) : item;
                html += `<li>${escapeHtml(String(label))}</li>`;
            });
            if (data[k].length > 10) html += `<li>...and ${data[k].length - 10} more</li>`;
            html += '</ul>';
        }
    });

    // If nothing rendered, show JSON
    if (!html) {
        html = `<pre style="color:rgba(255,255,255,0.8);background:rgba(0,0,0,0.2);padding:16px;border-radius:8px;overflow-x:auto;">${JSON.stringify(data, null, 2)}</pre>`;
    }

    return html;
}

/**
 * Clear hypothetical results
 */
function clearHypoResults() {
    const resultsSection = document.getElementById('hypoResultsSection');
    const input = document.getElementById('hypoQueryInput');
    if (resultsSection) resultsSection.style.display = 'none';
    if (input) input.value = '';
}
