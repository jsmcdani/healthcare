/**
 * Org Comparison App - Compare orgs for schema/automation/permission drift
 *
 * URL params:
 * - orgIds: comma-separated org IDs (e.g., "00D...,00D...")
 * - mode: homogeneous | acquisition
 */
(function() {
    'use strict';

    // State
    const state = {
        orgIds: [],
        mode: 'homogeneous',
        orgs: {
            orgA: { id: null, name: null },
            orgB: { id: null, name: null }
        },
        activeIntent: 'xorg:full',
        diffData: null,
        filters: {
            status: 'differences',  // Default to showing only differences (not matches)
            category: 'all',
            search: '',
            showPackages: false  // Default to hiding managed packages
        },
        expandedCategories: new Set()
    };

    // Elements cache
    const elements = {};

    // Initialize
    document.addEventListener('DOMContentLoaded', init);

    function init() {
        cacheElements();
        parseUrlParams();
        wireEventListeners();
        loadOrgDetails();
        loadComparison();
    }

    function cacheElements() {
        elements.orgPills = document.getElementById('orgPills');
        elements.exportBtn = document.getElementById('exportBtn');

        // Tabs
        elements.intentTabs = document.querySelectorAll('.intent-tab');

        // Summary
        elements.summaryBar = document.getElementById('summaryBar');
        elements.matchCount = document.getElementById('matchCount');
        elements.driftCount = document.getElementById('driftCount');
        elements.orgAOnlyCount = document.getElementById('orgAOnlyCount');
        elements.orgBOnlyCount = document.getElementById('orgBOnlyCount');
        elements.orgAOnlyLabel = document.getElementById('orgAOnlyLabel');
        elements.orgBOnlyLabel = document.getElementById('orgBOnlyLabel');
        elements.overlapPercent = document.getElementById('overlapPercent');

        // Filters
        elements.statusFilter = document.getElementById('statusFilter');
        elements.categoryFilter = document.getElementById('categoryFilter');
        elements.searchInput = document.getElementById('searchInput');
        elements.expandAllBtn = document.getElementById('expandAllBtn');
        elements.collapseAllBtn = document.getElementById('collapseAllBtn');
        elements.packagesOff = document.getElementById('packagesOff');
        elements.packagesOn = document.getElementById('packagesOn');

        // Table
        elements.diffTableContainer = document.getElementById('diffTableContainer');
        elements.loadingState = document.getElementById('loadingState');
        elements.emptyState = document.getElementById('emptyState');
        elements.errorState = document.getElementById('errorState');
        elements.errorMessage = document.getElementById('errorMessage');
        elements.retryBtn = document.getElementById('retryBtn');
        elements.diffTable = document.getElementById('diffTable');
        elements.diffTableBody = document.getElementById('diffTableBody');
        elements.colOrgA = document.getElementById('colOrgA');
        elements.colOrgB = document.getElementById('colOrgB');
    }

    function parseUrlParams() {
        const params = new URLSearchParams(window.location.search);
        const orgIds = params.get('orgIds');
        const mode = params.get('mode');
        const intent = params.get('intent');

        if (orgIds) {
            state.orgIds = orgIds.split(',').filter(id => id);
        }

        if (mode) {
            state.mode = mode;
        }

        // Set active intent from URL param (default to xorg:full)
        const validIntents = ['xorg:full', 'xorg:schema', 'xorg:automation', 'xorg:code', 'xorg:permissions'];
        if (intent && validIntents.includes(intent)) {
            state.activeIntent = intent;
        }

        // Need at least 2 orgs
        if (state.orgIds.length < 2) {
            showError('At least 2 orgs required for comparison. Please select orgs from the Capability Gallery.');
            return;
        }

        // Assign to orgA/orgB
        state.orgs.orgA.id = state.orgIds[0];
        state.orgs.orgB.id = state.orgIds[1];

        // Update active tab UI
        updateActiveTab();
    }

    function wireEventListeners() {
        // Intent tabs
        elements.intentTabs.forEach(tab => {
            tab.addEventListener('click', () => {
                const intent = tab.dataset.intent;
                if (intent !== state.activeIntent) {
                    state.activeIntent = intent;
                    updateActiveTab();
                    loadComparison();
                }
            });
        });

        // Filters
        elements.statusFilter?.addEventListener('change', (e) => {
            state.filters.status = e.target.value;
            applyFilters();
        });

        elements.categoryFilter?.addEventListener('change', (e) => {
            state.filters.category = e.target.value;
            applyFilters();
        });

        elements.searchInput?.addEventListener('input', (e) => {
            state.filters.search = e.target.value.toLowerCase().trim();
            applyFilters();
        });

        // Packages toggle
        elements.packagesOff?.addEventListener('change', () => {
            state.filters.showPackages = false;
            applyFilters();
        });
        elements.packagesOn?.addEventListener('change', () => {
            state.filters.showPackages = true;
            applyFilters();
        });

        // Expand/Collapse
        elements.expandAllBtn?.addEventListener('click', expandAll);
        elements.collapseAllBtn?.addEventListener('click', collapseAll);

        // Export
        elements.exportBtn?.addEventListener('click', exportToCsv);

        // Retry
        elements.retryBtn?.addEventListener('click', loadComparison);
    }

    async function loadOrgDetails() {
        try {
            // Fetch org details to get names
            const response = await fetch('/api/org/context');
            const payload = await response.json();

            if (payload.success && payload.data?.allOrgs) {
                const allOrgs = payload.data.allOrgs;

                // Find org A and B in the list
                const orgA = allOrgs.find(o => o.orgId === state.orgs.orgA.id);
                const orgB = allOrgs.find(o => o.orgId === state.orgs.orgB.id);

                if (orgA) {
                    state.orgs.orgA.name = orgA.name || orgA.orgId;
                }
                if (orgB) {
                    state.orgs.orgB.name = orgB.name || orgB.orgId;
                }
            }
        } catch (error) {
            console.warn('Could not load org details:', error);
        }

        updateOrgPills();
        updateOrgLabels();
    }

    function updateOrgPills() {
        if (!elements.orgPills) return;

        const orgAName = state.orgs.orgA.name || state.orgs.orgA.id || 'Org A';
        const orgBName = state.orgs.orgB.name || state.orgs.orgB.id || 'Org B';

        elements.orgPills.innerHTML = `
            <span class="org-pill org-a">
                <i class="bi bi-circle-fill"></i>
                ${escapeHtml(orgAName)}
            </span>
            <span class="org-pill-separator">vs</span>
            <span class="org-pill org-b">
                <i class="bi bi-circle-fill"></i>
                ${escapeHtml(orgBName)}
            </span>
        `;
    }

    function updateOrgLabels() {
        const orgAName = state.orgs.orgA.name || 'Org A';
        const orgBName = state.orgs.orgB.name || 'Org B';

        if (elements.colOrgA) {
            elements.colOrgA.textContent = orgAName;
        }
        if (elements.colOrgB) {
            elements.colOrgB.textContent = orgBName;
        }
        if (elements.orgAOnlyLabel) {
            elements.orgAOnlyLabel.textContent = `${orgAName} Only`;
        }
        if (elements.orgBOnlyLabel) {
            elements.orgBOnlyLabel.textContent = `${orgBName} Only`;
        }
    }

    function updateActiveTab() {
        elements.intentTabs.forEach(tab => {
            tab.classList.toggle('active', tab.dataset.intent === state.activeIntent);
        });
    }

    async function loadComparison() {
        if (state.orgIds.length < 2) return;

        showLoading();

        try {
            const response = await fetch('/api/cross-org/compare', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    orgIds: state.orgIds,
                    intentType: state.activeIntent,
                    mode: state.mode
                })
            });

            const payload = await response.json();

            if (payload.success && payload.data) {
                state.diffData = payload.data;
                renderDiffData();
            } else {
                showError(payload.error || 'Comparison failed');
            }
        } catch (error) {
            console.error('Comparison failed:', error);
            showError('Failed to connect to server. Please try again.');
        }
    }

    function renderDiffData() {
        if (!state.diffData) return;

        const data = state.diffData;

        // Update summary
        updateSummary(data.summary);

        // Populate category filter
        populateCategoryFilter(data.items);

        // Render table
        renderDiffTable(data.items);

        // Show table
        showTable();

        // Apply filters (for package hiding on initial load)
        applyFilters();
    }

    function updateSummary(summary) {
        if (!summary) return;

        if (elements.matchCount) {
            elements.matchCount.textContent = formatNumber(summary.matchCount || 0);
        }
        if (elements.driftCount) {
            elements.driftCount.textContent = formatNumber(summary.driftCount || 0);
        }
        if (elements.orgAOnlyCount) {
            elements.orgAOnlyCount.textContent = formatNumber(summary.orgAOnlyCount || 0);
        }
        if (elements.orgBOnlyCount) {
            elements.orgBOnlyCount.textContent = formatNumber(summary.orgBOnlyCount || 0);
        }
        if (elements.overlapPercent) {
            elements.overlapPercent.textContent = (summary.overlapPercent || 0) + '%';
        }
    }

    function populateCategoryFilter(items) {
        if (!elements.categoryFilter || !items) return;

        // Get unique categories
        const categories = [...new Set(items.map(item => item.category || 'Other'))].sort();

        elements.categoryFilter.innerHTML = '<option value="all">All Categories</option>';
        categories.forEach(cat => {
            const option = document.createElement('option');
            option.value = cat;
            option.textContent = cat.charAt(0).toUpperCase() + cat.slice(1);
            elements.categoryFilter.appendChild(option);
        });
    }

    function renderDiffTable(items) {
        if (!elements.diffTableBody || !items) return;

        // Group items by category/parent
        const grouped = groupItemsByCategory(items);

        let html = '';

        for (const [category, categoryItems] of Object.entries(grouped)) {
            const isExpanded = state.expandedCategories.has(category);
            const expandedClass = isExpanded ? '' : 'collapsed';

            // Category summary
            const summary = getCategorySummary(categoryItems);

            // Category row
            html += `
                <tr class="category-row ${expandedClass}" data-category="${escapeHtml(category)}">
                    <td>
                        <i class="bi bi-chevron-down expand-icon"></i>
                    </td>
                    <td colspan="3">
                        <span class="category-name">
                            ${escapeHtml(category)}
                            <span class="category-count">${categoryItems.length} items</span>
                        </span>
                    </td>
                    <td class="text-center">
                        ${renderCategorySummaryBadges(summary)}
                    </td>
                </tr>
            `;

            // Item rows
            for (const item of categoryItems) {
                const hiddenClass = isExpanded ? '' : 'hidden';
                html += renderItemRow(item, category, hiddenClass);
            }
        }

        elements.diffTableBody.innerHTML = html;

        // Wire category row click handlers
        wireCategoryRowListeners();
    }

    function groupItemsByCategory(items) {
        const grouped = {};
        for (const item of items) {
            const category = (item.parentKey || item.category || 'Other').trim();
            if (!grouped[category]) {
                grouped[category] = [];
            }
            grouped[category].push(item);
        }

        // Sort categories alphabetically
        const sortedKeys = Object.keys(grouped).sort();
        const sortedGrouped = {};
        for (const key of sortedKeys) {
            sortedGrouped[key] = grouped[key];
        }
        return sortedGrouped;
    }

    function getCategorySummary(items) {
        return {
            match: items.filter(i => i.status === 'MATCH').length,
            drift: items.filter(i => i.status === 'DRIFT').length,
            orgAOnly: items.filter(i => i.status === 'ORG_A_ONLY').length,
            orgBOnly: items.filter(i => i.status === 'ORG_B_ONLY').length
        };
    }

    function renderCategorySummaryBadges(summary) {
        let html = '';
        if (summary.drift > 0) {
            html += `<span class="status-badge DRIFT">${summary.drift}</span> `;
        }
        if (summary.orgAOnly > 0) {
            html += `<span class="status-badge ORG_A_ONLY">${summary.orgAOnly}</span> `;
        }
        if (summary.orgBOnly > 0) {
            html += `<span class="status-badge ORG_B_ONLY">${summary.orgBOnly}</span> `;
        }
        return html || `<span class="status-badge MATCH">${summary.match}</span>`;
    }

    function renderItemRow(item, category, hiddenClass) {
        const key = item.key || '';
        const status = item.status || 'MATCH';
        const orgAValue = item.orgA?.value || '-';
        const orgBValue = item.orgB?.value || '-';
        const driftReason = item.driftReason || '';
        const severity = item.severity || '';

        const orgAClass = orgAValue === '-' ? 'empty' : '';
        const orgBClass = orgBValue === '-' ? 'empty' : '';

        let html = `
            <tr class="item-row ${hiddenClass}" data-category="${escapeHtml(category)}" data-status="${status}" data-key="${escapeHtml(key)}">
                <td></td>
                <td class="col-item">
                    ${severity ? `<span class="severity-indicator ${severity}"></span>` : ''}
                    <span class="item-key">${escapeHtml(key)}</span>
                    ${driftReason ? `<div class="drift-reason">${escapeHtml(driftReason)}</div>` : ''}
                </td>
                <td class="col-org-a">
                    <span class="item-value ${orgAClass}">${escapeHtml(orgAValue)}</span>
                </td>
                <td class="col-org-b">
                    <span class="item-value ${orgBClass}">${escapeHtml(orgBValue)}</span>
                </td>
                <td class="col-status text-center">
                    <span class="status-badge ${status}">${formatStatus(status)}</span>
                </td>
            </tr>
        `;

        return html;
    }

    function formatStatus(status) {
        switch (status) {
            case 'MATCH': return 'Match';
            case 'DRIFT': return 'Drift';
            case 'ORG_A_ONLY': return state.orgs.orgA.name ? state.orgs.orgA.name.slice(0, 8) : 'A Only';
            case 'ORG_B_ONLY': return state.orgs.orgB.name ? state.orgs.orgB.name.slice(0, 8) : 'B Only';
            default: return status;
        }
    }

    function wireCategoryRowListeners() {
        const categoryRows = elements.diffTableBody.querySelectorAll('.category-row');
        categoryRows.forEach(row => {
            row.addEventListener('click', () => {
                const category = row.dataset.category;
                toggleCategory(category);
            });
        });
    }

    function toggleCategory(category) {
        const isExpanded = state.expandedCategories.has(category);

        if (isExpanded) {
            state.expandedCategories.delete(category);
        } else {
            state.expandedCategories.add(category);
        }

        const nowExpanded = state.expandedCategories.has(category);

        // Update UI - toggle visibility
        const allRows = elements.diffTableBody.querySelectorAll('tr');
        allRows.forEach(row => {
            if (row.dataset.category === category) {
                if (row.classList.contains('category-row')) {
                    row.classList.toggle('collapsed', !nowExpanded);
                } else if (row.classList.contains('item-row')) {
                    row.classList.toggle('hidden', !nowExpanded);
                }
            }
        });

        // Re-apply filters after toggling (to respect status filter like "Differences Only")
        applyFilters();
    }

    function expandAll() {
        const categoryRows = elements.diffTableBody.querySelectorAll('.category-row');
        categoryRows.forEach(row => {
            const category = row.dataset.category;
            state.expandedCategories.add(category);
            row.classList.remove('collapsed');
        });

        const itemRows = elements.diffTableBody.querySelectorAll('.item-row');
        itemRows.forEach(row => row.classList.remove('hidden'));

        // Re-apply filters after expanding (to hide MATCH items when "Differences Only" is selected)
        applyFilters();
    }

    function collapseAll() {
        state.expandedCategories.clear();

        const categoryRows = elements.diffTableBody.querySelectorAll('.category-row');
        categoryRows.forEach(row => row.classList.add('collapsed'));

        const itemRows = elements.diffTableBody.querySelectorAll('.item-row');
        itemRows.forEach(row => row.classList.add('hidden'));
    }

    function applyFilters() {
        const { status, category, search, showPackages } = state.filters;

        // Helper: package has namespace prefix, so TWO __ sequences
        // e.g., APXT_CMQR__Conga_Merge_Query__c (package) vs ALN_Data__c (custom)
        function isPackage(name) {
            if (!name) return false;
            const matches = name.match(/__/g);
            return matches && matches.length >= 2;
        }

        // CATEGORY rows
        const categoryRows = elements.diffTableBody.querySelectorAll('.category-row');
        categoryRows.forEach(row => {
            const cat = row.dataset.category || '';
            row.style.display = (!showPackages && isPackage(cat)) ? 'none' : '';
        });

        // ITEM rows
        const itemRows = elements.diffTableBody.querySelectorAll('.item-row');
        itemRows.forEach(row => {
            const rowCategory = row.dataset.category || '';
            const rowStatus = row.dataset.status;
            const rowKey = row.dataset.key || '';
            const rowText = row.textContent.toLowerCase();

            // Clear previous filter style
            row.style.display = '';

            // Package filter - check both category and item key
            if (!showPackages && (isPackage(rowCategory) || isPackage(rowKey))) {
                row.style.display = 'none';
                return;
            }

            // Respect collapse state
            if (row.classList.contains('hidden')) {
                return;
            }

            // Other filters
            let hide = false;

            if (status === 'differences' && rowStatus === 'MATCH') {
                hide = true;
            } else if (status !== 'all' && status !== 'differences' && rowStatus !== status) {
                hide = true;
            }

            if (!hide && category !== 'all' && rowCategory !== category) {
                hide = true;
            }

            if (!hide && search && !rowText.includes(search)) {
                hide = true;
            }

            if (hide) {
                row.style.display = 'none';
            }
        });
    }

    function exportToCsv() {
        if (!state.diffData?.items) return;

        const items = state.diffData.items;
        const orgAName = state.orgs.orgA.name || 'Org A';
        const orgBName = state.orgs.orgB.name || 'Org B';

        // CSV header
        let csv = `"Item","Category","${orgAName}","${orgBName}","Status","Drift Reason"\n`;

        // CSV rows
        for (const item of items) {
            const key = (item.key || '').replace(/"/g, '""');
            const category = (item.parentKey || item.category || 'Other').replace(/"/g, '""');
            const orgA = (item.orgA?.value || '-').replace(/"/g, '""');
            const orgB = (item.orgB?.value || '-').replace(/"/g, '""');
            const status = item.status || 'MATCH';
            const reason = (item.driftReason || '').replace(/"/g, '""');

            csv += `"${key}","${category}","${orgA}","${orgB}","${status}","${reason}"\n`;
        }

        // Download
        const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `org-comparison-${state.activeIntent.replace('xorg:', '')}-${Date.now()}.csv`);
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        URL.revokeObjectURL(url);
    }

    // UI State helpers
    function showLoading() {
        elements.loadingState?.classList.remove('d-none');
        elements.emptyState?.classList.add('d-none');
        elements.errorState?.classList.add('d-none');
        elements.diffTable?.classList.add('d-none');
    }

    function showTable() {
        elements.loadingState?.classList.add('d-none');
        elements.emptyState?.classList.add('d-none');
        elements.errorState?.classList.add('d-none');

        if (state.diffData?.items?.length > 0) {
            elements.diffTable?.classList.remove('d-none');
        } else {
            elements.emptyState?.classList.remove('d-none');
        }
    }

    function showError(message) {
        elements.loadingState?.classList.add('d-none');
        elements.emptyState?.classList.add('d-none');
        elements.diffTable?.classList.add('d-none');
        elements.errorState?.classList.remove('d-none');

        if (elements.errorMessage) {
            elements.errorMessage.textContent = message;
        }
    }

    // Utilities
    function formatNumber(num) {
        if (num >= 1000) {
            return (num / 1000).toFixed(1) + 'K';
        }
        return num.toString();
    }

    function escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text || '';
        return div.innerHTML;
    }
})();
