/**
 * Capability Gallery - Main entry point for OrgAgent Capability UI V1
 *
 * Information Architecture: Customer -> Org -> Capability -> Target -> Results -> Take Action
 *
 * Multi-Org Support:
 * - Checkbox-based multi-select for org picker
 * - Mode detection: single | homogeneous | acquisition
 * - URL params: ?orgIds=...&mode=...
 */
(function() {
    'use strict';

    // Capability definitions with routing
    const CAPABILITIES = {
        'system-landscape': {
            name: 'System Landscape',
            question: 'What exists in this org?',
            url: '/org-landing.html',
            requiresTarget: false
        },
        'automation-topology': {
            name: 'Automation Topology',
            question: 'How do automations interact?',
            url: '/execution-explorer.html',
            requiresTarget: false
        },
        'change-impact': {
            name: 'Change Analysis',
            question: 'If I change this, what else is affected?',
            url: '/change-impact.html',
            requiresTarget: true
        },
        'risk-fragility': {
            name: 'Risk & Fragility',
            question: 'Where is this system likely to fail?',
            url: '/technical-debt-dashboard.html',
            requiresTarget: false
        },
        'technical-debt': {
            name: 'Technical Debt',
            question: 'What should we clean up?',
            url: '/technical-debt-dashboard.html',
            requiresTarget: false
        },
        'data-protection': {
            name: 'Data Semantics & Protection',
            question: 'How is data classified and protected?',
            url: '/permission-analysis-ui.html',
            requiresTarget: false
        },
        'org-documentation': {
            name: 'Org Documentation',
            question: 'Generate professional documentation',
            url: '/org-documentation.html',
            requiresTarget: false,
            icon: 'bi-file-earmark-pdf',
            color: '#6f42c1',
            badge: 'Customer Deliverable'
        },
        'org-comparison': {
            name: 'Org Comparison',
            question: 'Compare orgs for drift and differences',
            url: '/org-comparison.html',
            requiresTarget: false,
            requiresMultiOrg: true,
            icon: 'bi-arrow-left-right',
            color: '#22c55e',
            badge: 'Cross-Org Analysis'
        },
        'execution-explorer': {
            name: 'Execution Explorer',
            question: 'What runs when a record saves?',
            url: '/execution-explorer.html',
            requiresTarget: true
        },
        'flow-optimizer': {
            name: 'Flow Optimizer',
            question: 'How can I improve my flows?',
            url: '/flow-optimizer.html',
            requiresTarget: true
        },
        'apex-analyzer': {
            name: 'Apex Analyzer',
            question: 'What\'s happening in my Apex code?',
            url: '/apex-analyzer.html',
            requiresTarget: true
        },
        // Cross-Org Capabilities (shown when 2+ orgs selected)
        'xorg-schema': {
            name: 'Schema Comparison',
            question: 'Compare objects and fields across orgs',
            url: '/org-comparison.html',
            requiresTarget: false,
            requiresMultiOrg: true,
            intentType: 'xorg:schema'
        },
        'xorg-automation': {
            name: 'Automation Drift',
            question: 'Find automation differences between orgs',
            url: '/org-comparison.html',
            requiresTarget: false,
            requiresMultiOrg: true,
            intentType: 'xorg:automation'
        },
        'xorg-permissions': {
            name: 'Permission Gaps',
            question: 'Compare security settings across orgs',
            url: '/org-comparison.html',
            requiresTarget: false,
            requiresMultiOrg: true,
            intentType: 'xorg:permissions'
        },
        'xorg-full': {
            name: 'Full Org Comparison',
            question: 'Complete side-by-side org analysis',
            url: '/org-comparison.html',
            requiresTarget: false,
            requiresMultiOrg: true,
            intentType: 'xorg:full'
        }
    };

    // State - extended for multi-org support
    const state = {
        // Primary org (backward compatibility)
        orgId: null,
        orgName: null,
        customerName: null,

        // Multi-org state
        selectedOrgIds: [],           // Array of selected org IDs
        multiOrgMode: 'single',       // 'single' | 'homogeneous' | 'acquisition'
        customerId: null,             // Customer name for cross-org lookups

        // All available orgs
        allOrgs: [],

        // UI state
        timeMode: 'current',
        coreOnly: true,
        searchTerm: ''
    };

    // Elements cache
    const elements = {};

    // Initialize on DOM ready
    document.addEventListener('DOMContentLoaded', init);

    function init() {
        cacheElements();
        wireEventListeners();
        applyFilters();
        restoreSelectionFromSession();

        // Load org context with error handling - don't block page load
        loadOrgContext().catch(err => console.error('Org context load failed:', err));
    }

    function cacheElements() {
        // Multi-org selector elements
        elements.multiOrgSelector = document.getElementById('multiOrgSelector');
        elements.orgDropdownBtn = document.getElementById('orgDropdownBtn');
        elements.orgDropdownMenu = document.getElementById('orgDropdownMenu');
        elements.selectedOrgsLabel = elements.orgDropdownBtn?.querySelector('.selected-orgs-label');
        elements.orgCountBadge = elements.orgDropdownBtn?.querySelector('.org-count-badge');
        elements.multiOrgModeBadge = document.getElementById('multiOrgModeBadge');
        elements.modeBadgeText = document.getElementById('modeBadgeText');

        // Header elements
        elements.customerName = document.getElementById('customerName');
        elements.orgName = document.getElementById('orgName');
        elements.scopeLabel = document.getElementById('scopeLabel');
        elements.healthIndicator = document.getElementById('healthIndicator');

        // Gallery elements
        elements.capabilitySearch = document.getElementById('capabilitySearch');
        elements.coreOnlyToggle = document.getElementById('coreOnlyToggle');
        elements.capabilityGrid = document.getElementById('capabilityGrid');
        elements.savedAnalyses = document.getElementById('savedAnalyses');

        // Summary stats (now in collapsible left rail section)
        elements.statObjects = document.getElementById('statObjects');
        elements.statFields = document.getElementById('statFields');
        elements.statFlows = document.getElementById('statFlows');
        elements.statApex = document.getElementById('statApex');
        elements.statProfiles = document.getElementById('statProfiles');
    }

    function restoreSelectionFromSession() {
        // Check URL params first
        const urlParams = new URLSearchParams(window.location.search);
        const urlOrgIds = urlParams.get('orgIds');
        const urlMode = urlParams.get('mode');

        if (urlOrgIds) {
            state.selectedOrgIds = urlOrgIds.split(',').filter(id => id);
            state.multiOrgMode = urlMode || 'homogeneous';
            return;
        }

        // Fall back to sessionStorage
        const storedOrgIds = sessionStorage.getItem('selectedOrgIds');
        const storedMode = sessionStorage.getItem('multiOrgMode');
        const storedSingleOrg = sessionStorage.getItem('selectedOrgId');

        if (storedOrgIds) {
            try {
                state.selectedOrgIds = JSON.parse(storedOrgIds);
                state.multiOrgMode = storedMode || 'single';
            } catch (e) {
                console.warn('Failed to parse stored org IDs:', e);
            }
        } else if (storedSingleOrg) {
            // Backward compatibility: single org selection
            state.selectedOrgIds = [storedSingleOrg];
            state.multiOrgMode = 'single';
        }
    }

    function saveSelectionToSession() {
        sessionStorage.setItem('selectedOrgIds', JSON.stringify(state.selectedOrgIds));
        sessionStorage.setItem('multiOrgMode', state.multiOrgMode);

        // Backward compat: also set single org ID if only one selected
        if (state.selectedOrgIds.length === 1) {
            sessionStorage.setItem('selectedOrgId', state.selectedOrgIds[0]);
        } else if (state.selectedOrgIds.length > 0) {
            // For multi-org, set primary as the first one
            sessionStorage.setItem('selectedOrgId', state.selectedOrgIds[0]);
        }
    }

    async function loadOrgContext() {
        try {
            // Add timeout to prevent infinite hang
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 5000);

            const response = await fetch('/api/org/context', { signal: controller.signal });
            clearTimeout(timeoutId);

            const payload = await response.json();

            if (payload.success && payload.data) {
                // Store all orgs (filter to valid Salesforce org IDs)
                state.allOrgs = (payload.data.allOrgs || []).filter(o =>
                    typeof o.orgId === 'string' && o.orgId.startsWith('00D')
                );

                // If no selection was restored, use API's primary org
                if (state.selectedOrgIds.length === 0) {
                    state.orgId = payload.data.orgId;
                    const details = payload.data.orgDetails || {};
                    state.orgName = details.name || payload.data.orgId;

                    const rawCustomer = details.customerName || '';
                    state.customerName = (rawCustomer && rawCustomer !== 'Unknown' && rawCustomer !== 'Unknown Customer')
                        ? rawCustomer
                        : state.orgName;

                    if (state.customerName === state.orgName) {
                        state.orgName = details.type || 'Production';
                    }

                    state.selectedOrgIds = [payload.data.orgId];
                    state.multiOrgMode = 'single';
                } else {
                    // Selection was restored - set state.orgId and names from the first selected org
                    state.orgId = state.selectedOrgIds[0];
                    const selectedOrg = state.allOrgs.find(o => o.orgId === state.orgId);
                    if (selectedOrg) {
                        state.orgName = selectedOrg.name || state.orgId;
                        const rawCustomer = selectedOrg.customerName || '';
                        state.customerName = (rawCustomer && rawCustomer !== 'Unknown' && rawCustomer !== 'Unknown Customer')
                            ? rawCustomer
                            : state.orgName;
                    }
                }

                console.log(`📍 Org context loaded. Selected: [${state.selectedOrgIds.join(', ')}], Mode: ${state.multiOrgMode}`);

                renderMultiOrgSelector();
                updateOrgDisplay();
                detectMultiOrgMode();
                updateMultiOrgUI();
                loadOrgSummary();
                loadSavedAnalyses();
            } else {
                showOrgError('Unable to load org context');
            }
        } catch (error) {
            console.error('Failed to load org context:', error);
            if (error.name === 'AbortError') {
                showOrgError('Connection timeout - using defaults');
            } else {
                showOrgError('Unable to connect to server');
            }
            // Still allow page to function with fallback
            state.orgId = 'default';
            state.orgName = 'Organization';
            state.customerName = 'Customer';
            state.selectedOrgIds = [];
            renderMultiOrgSelector();
            updateOrgDisplay();
        }
    }

    function groupOrgsByCustomer(orgs) {
        const groups = {};
        for (const org of orgs) {
            const customer = org.customerName || 'Unknown Customer';
            if (!groups[customer]) {
                groups[customer] = [];
            }
            groups[customer].push(org);
        }
        return groups;
    }

    function renderMultiOrgSelector() {
        if (!elements.orgDropdownMenu || !state.allOrgs) return;

        const orgsByCustomer = groupOrgsByCustomer(state.allOrgs);
        const customerNames = Object.keys(orgsByCustomer).sort();

        let html = '';

        // Add "Select All (Same Customer)" if multiple orgs from same customer
        const customersWithMultipleOrgs = customerNames.filter(c => orgsByCustomer[c].length > 1);
        if (customersWithMultipleOrgs.length > 0) {
            html += `
                <li class="select-all-row">
                    <label>
                        <input type="checkbox" id="selectAllSameCustomer">
                        <span>Select All (Same Customer)</span>
                    </label>
                </li>
            `;
        }

        // Render orgs grouped by customer
        for (const customer of customerNames) {
            const orgs = orgsByCustomer[customer];

            // Customer header
            html += `<li class="customer-group-header">${escapeHtml(customer)}</li>`;

            // Org checkboxes
            for (const org of orgs) {
                const checked = state.selectedOrgIds.includes(org.orgId) ? 'checked' : '';
                const typeBadgeClass = getOrgTypeBadgeClass(org.type);
                const typeLabel = org.type || 'Org';

                html += `
                    <li>
                        <label class="org-checkbox" data-org-id="${org.orgId}" data-customer="${escapeHtml(customer)}">
                            <input type="checkbox" value="${org.orgId}" ${checked}>
                            <span class="org-name">${escapeHtml(org.name || org.orgId)}</span>
                            <span class="org-type-badge ${typeBadgeClass}">${escapeHtml(typeLabel)}</span>
                        </label>
                    </li>
                `;
            }
        }

        elements.orgDropdownMenu.innerHTML = html;

        // Wire checkbox event listeners
        wireOrgCheckboxListeners();
    }

    function getOrgTypeBadgeClass(type) {
        if (!type) return '';
        const lowerType = type.toLowerCase();
        if (lowerType.includes('prod')) return 'production';
        if (lowerType.includes('sandbox') || lowerType.includes('full') || lowerType.includes('partial') || lowerType.includes('dev')) return 'sandbox';
        return '';
    }

    function wireOrgCheckboxListeners() {
        // Individual org checkboxes
        const checkboxes = elements.orgDropdownMenu.querySelectorAll('.org-checkbox input[type="checkbox"]');
        checkboxes.forEach(checkbox => {
            checkbox.addEventListener('change', handleOrgCheckboxChange);
        });

        // Select all checkbox
        const selectAllCheckbox = document.getElementById('selectAllSameCustomer');
        if (selectAllCheckbox) {
            selectAllCheckbox.addEventListener('change', handleSelectAllChange);
        }
    }

    function handleOrgCheckboxChange(e) {
        const orgId = e.target.value;
        const isChecked = e.target.checked;

        if (isChecked) {
            if (!state.selectedOrgIds.includes(orgId)) {
                state.selectedOrgIds.push(orgId);
            }
        } else {
            state.selectedOrgIds = state.selectedOrgIds.filter(id => id !== orgId);
        }

        // Update primary org (first selected)
        if (state.selectedOrgIds.length > 0) {
            state.orgId = state.selectedOrgIds[0];
            const primaryOrg = state.allOrgs.find(o => o.orgId === state.orgId);
            if (primaryOrg) {
                state.orgName = primaryOrg.name || state.orgId;
                state.customerName = primaryOrg.customerName || 'Unknown';
            }
        }

        detectMultiOrgMode();
        updateMultiOrgUI();
        saveSelectionToSession();

        // Also set primary on server
        if (state.selectedOrgIds.length > 0) {
            fetch(`/api/org/set-primary/${state.selectedOrgIds[0]}`, { method: 'POST' })
                .catch(err => console.warn('Could not set primary:', err));
        }

        console.log(`🔄 Selected orgs: [${state.selectedOrgIds.join(', ')}], Mode: ${state.multiOrgMode}`);
    }

    function handleSelectAllChange(e) {
        const isChecked = e.target.checked;

        if (isChecked && state.selectedOrgIds.length > 0) {
            // Find the customer of the first selected org
            const firstOrg = state.allOrgs.find(o => o.orgId === state.selectedOrgIds[0]);
            if (firstOrg) {
                const customer = firstOrg.customerName || 'Unknown';
                // Select all orgs from that customer
                const customerOrgs = state.allOrgs.filter(o => o.customerName === customer);
                state.selectedOrgIds = customerOrgs.map(o => o.orgId);
            }
        } else if (!isChecked) {
            // Deselect all but keep primary
            if (state.selectedOrgIds.length > 0) {
                state.selectedOrgIds = [state.selectedOrgIds[0]];
            }
        }

        // Update checkboxes
        renderMultiOrgSelector();
        detectMultiOrgMode();
        updateMultiOrgUI();
        saveSelectionToSession();
    }

    function detectMultiOrgMode() {
        if (state.selectedOrgIds.length <= 1) {
            state.multiOrgMode = 'single';
            state.customerId = null;
            return;
        }

        // Get customer names of selected orgs
        const selectedOrgs = state.allOrgs.filter(o => state.selectedOrgIds.includes(o.orgId));
        const customers = [...new Set(selectedOrgs.map(o => o.customerName || 'Unknown'))];

        if (customers.length === 1) {
            state.multiOrgMode = 'homogeneous';
            state.customerId = customers[0];
        } else {
            state.multiOrgMode = 'acquisition';
            state.customerId = null;
        }
    }

    function updateMultiOrgUI() {
        // Update dropdown button label
        if (elements.selectedOrgsLabel) {
            if (state.selectedOrgIds.length === 0) {
                elements.selectedOrgsLabel.textContent = 'Select organization...';
            } else if (state.selectedOrgIds.length === 1) {
                const org = state.allOrgs.find(o => o.orgId === state.selectedOrgIds[0]);
                elements.selectedOrgsLabel.textContent = org?.name || state.selectedOrgIds[0];
            } else {
                // Show names of selected orgs (abbreviated)
                const selectedOrgs = state.allOrgs.filter(o => state.selectedOrgIds.includes(o.orgId));
                const names = selectedOrgs.map(o => o.name || o.orgId);
                if (names.length <= 2) {
                    elements.selectedOrgsLabel.textContent = names.join(', ');
                } else {
                    elements.selectedOrgsLabel.textContent = `${names[0]}, ${names[1]}...`;
                }
            }
        }

        // Update count badge
        if (elements.orgCountBadge) {
            if (state.selectedOrgIds.length > 1) {
                elements.orgCountBadge.textContent = state.selectedOrgIds.length;
                elements.orgCountBadge.classList.remove('d-none');
            } else {
                elements.orgCountBadge.classList.add('d-none');
            }
        }

        // Update mode badge
        if (elements.multiOrgModeBadge) {
            if (state.multiOrgMode !== 'single') {
                elements.multiOrgModeBadge.classList.remove('d-none');
                elements.multiOrgModeBadge.classList.toggle('acquisition', state.multiOrgMode === 'acquisition');

                if (elements.modeBadgeText) {
                    if (state.multiOrgMode === 'homogeneous') {
                        elements.modeBadgeText.textContent = `Homogeneous (${state.customerId})`;
                    } else {
                        elements.modeBadgeText.textContent = 'Acquisition Mode';
                    }
                }
            } else {
                elements.multiOrgModeBadge.classList.add('d-none');
            }
        }

        // Show/hide cross-org cards based on mode
        const crossOrgCards = document.querySelectorAll('.capability-card.cross-org-card');
        crossOrgCards.forEach(card => {
            if (state.multiOrgMode !== 'single') {
                card.classList.remove('d-none');
            } else {
                card.classList.add('d-none');
            }
        });

        // Update header breadcrumbs
        updateOrgDisplay();
    }

    function updateOrgDisplay() {
        if (elements.customerName && state.customerName) {
            elements.customerName.textContent = state.customerName;
        }
        if (elements.orgName && state.orgName) {
            elements.orgName.textContent = state.selectedOrgIds.length > 1
                ? `${state.selectedOrgIds.length} orgs`
                : state.orgName;
        }
    }

    async function loadOrgSummary() {
        if (!state.orgId || state.orgId === 'default') return;

        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 5000);

            const response = await fetch(`/api/org/summary?orgId=${state.orgId}`, { signal: controller.signal });
            clearTimeout(timeoutId);

            const payload = await response.json();

            if (payload.success && payload.data) {
                const stats = payload.data;

                // Update stats in left rail (collapsible section)
                if (elements.statObjects) elements.statObjects.textContent = formatNumber(stats.objects || 0);
                if (elements.statFields) elements.statFields.textContent = formatNumber(stats.fields || 0);
                if (elements.statFlows) elements.statFlows.textContent = formatNumber(stats.flows || 0);
                if (elements.statApex) elements.statApex.textContent = formatNumber(stats.apexClasses || 0);
                if (elements.statProfiles) elements.statProfiles.textContent = formatNumber(stats.profiles || 0);
            }
        } catch (error) {
            console.error('Failed to load org summary:', error);
        }
    }

    async function loadSavedAnalyses() {
        if (!state.orgId || state.orgId === 'default' || !elements.savedAnalyses) return;

        try {
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 5000);

            const response = await fetch(`/api/org/saved-analyses?orgId=${state.orgId}`, { signal: controller.signal });
            clearTimeout(timeoutId);

            const payload = await response.json();

            if (payload.success && payload.data?.length > 0) {
                elements.savedAnalyses.innerHTML = payload.data.map(analysis => `
                    <button class="btn btn-outline-secondary btn-sm w-100 mb-2 text-start saved-analysis-btn"
                            data-analysis-id="${analysis.id}">
                        <i class="bi bi-bookmark me-2"></i>
                        <span class="text-truncate">${analysis.name}</span>
                    </button>
                `).join('');

                // Wire click handlers
                elements.savedAnalyses.querySelectorAll('.saved-analysis-btn').forEach(btn => {
                    btn.addEventListener('click', () => loadSavedAnalysis(btn.dataset.analysisId));
                });
            } else {
                elements.savedAnalyses.innerHTML = '<p class="text-muted small">No saved analyses yet</p>';
            }
        } catch (error) {
            console.error('Failed to load saved analyses:', error);
        }
    }

    function loadSavedAnalysis(analysisId) {
        // Navigate to the saved analysis URL with context restored
        window.location.href = `/api/org/analysis/${analysisId}/restore`;
    }

    function wireEventListeners() {
        // Capability card clicks
        document.querySelectorAll('.capability-card').forEach(card => {
            card.addEventListener('click', (e) => {
                if (e.target.closest('.card-action')) return; // Let button handle it
                navigateToCapability(card.dataset.capability);
            });

            const actionBtn = card.querySelector('.card-action');
            if (actionBtn) {
                actionBtn.addEventListener('click', (e) => {
                    e.stopPropagation();
                    navigateToCapability(card.dataset.capability);
                });
            }
        });

        // Search
        if (elements.capabilitySearch) {
            elements.capabilitySearch.addEventListener('input', (e) => {
                state.searchTerm = e.target.value.toLowerCase().trim();
                applyFilters();
            });
        }

        // Core only toggle
        if (elements.coreOnlyToggle) {
            elements.coreOnlyToggle.addEventListener('change', (e) => {
                state.coreOnly = e.target.checked;
                applyFilters();
            });
        }

        // Time mode radios
        document.querySelectorAll('input[name="timeMode"]').forEach(radio => {
            radio.addEventListener('change', (e) => {
                state.timeMode = e.target.value;
                updateScopeLabel();
            });
        });
    }

    function navigateToCapability(capabilityKey) {
        const capability = CAPABILITIES[capabilityKey];
        if (!capability) {
            console.error('Unknown capability:', capabilityKey);
            return;
        }

        // Build URL with org context
        let url = capability.url;
        const params = new URLSearchParams();

        // Multi-org vs single-org params
        if (state.selectedOrgIds.length > 1) {
            params.set('orgIds', state.selectedOrgIds.join(','));
            params.set('mode', state.multiOrgMode);
        } else if (state.orgId) {
            params.set('orgId', state.orgId);
        }

        // Add intent type for cross-org capabilities
        if (capability.intentType) {
            params.set('intent', capability.intentType);
        }

        if (state.timeMode !== 'current') {
            params.set('timeMode', state.timeMode);
        }

        // Set capability in session objective before navigating
        if (window.SessionObjective) {
            SessionObjective.init(capabilityKey, {
                name: capability.name,
                question: capability.question,
                scope: {
                    timeMode: state.timeMode === 'current' ? 'Current' :
                              state.timeMode === 'compare' ? 'Compare' : 'Last 30 days'
                }
            });
        }

        if (params.toString()) {
            url += (url.includes('?') ? '&' : '?') + params.toString();
        }

        window.location.href = url;
    }

    function applyFilters() {
        const cards = document.querySelectorAll('.capability-card');

        cards.forEach(card => {
            const isCore = card.dataset.core === 'true';
            const requiresMultiOrg = card.dataset.requiresMultiOrg === 'true';
            const isCrossOrgCard = card.classList.contains('cross-org-card');
            const capabilityKey = card.dataset.capability;
            const capability = CAPABILITIES[capabilityKey];

            let visible = true;

            // Cross-org cards: only visible when in multi-org mode
            if (isCrossOrgCard) {
                visible = state.multiOrgMode !== 'single';
            } else {
                // Regular cards: apply core filter
                if (state.coreOnly && !isCore) {
                    visible = false;
                }
            }

            // Check search filter (applies to all cards)
            if (visible && state.searchTerm) {
                const searchable = [
                    capability?.name || '',
                    capability?.question || '',
                    card.querySelector('.card-desc')?.textContent || '',
                    card.querySelector('.card-includes')?.textContent || ''
                ].join(' ').toLowerCase();

                visible = searchable.includes(state.searchTerm);
            }

            card.classList.toggle('hidden', !visible);
        });
    }

    function updateScopeLabel() {
        if (!elements.scopeLabel) return;

        switch (state.timeMode) {
            case 'compare':
                elements.scopeLabel.textContent = 'Comparing Snapshots';
                break;
            case 'history':
                elements.scopeLabel.textContent = 'Last 30 Days';
                break;
            default:
                elements.scopeLabel.textContent = 'Current Snapshot';
        }
    }

    function showOrgError(message) {
        if (elements.selectedOrgsLabel) {
            elements.selectedOrgsLabel.textContent = message;
        }
        if (elements.healthIndicator) {
            elements.healthIndicator.innerHTML = `
                <i class="bi bi-exclamation-circle-fill text-warning"></i>
                <span>Connection Issue</span>
            `;
        }
    }

    function formatNumber(num) {
        if (num >= 1000000) {
            return (num / 1000000).toFixed(1) + 'M';
        }
        if (num >= 1000) {
            return (num / 1000).toFixed(1) + 'K';
        }
        return num.toString();
    }

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text;
        return div.innerHTML;
    }
})();
