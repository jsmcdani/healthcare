/**
 * DiffTable - Reusable component for displaying cross-org comparison data
 *
 * Usage:
 *   const diffTable = new DiffTable('containerId', {
 *     orgAName: 'Production',
 *     orgBName: 'Sandbox',
 *     onExport: (data) => { ... }
 *   });
 *
 *   diffTable.render(diffData);
 *
 * Diff Data Format:
 * {
 *   intentType: "xorg:schema",
 *   orgs: { orgA: { id, name }, orgB: { id, name } },
 *   summary: { matchCount, driftCount, orgAOnlyCount, orgBOnlyCount, overlapPercent },
 *   items: [
 *     {
 *       key: "Account.Rating",
 *       category: "field",
 *       parentKey: "Account",
 *       status: "DRIFT",  // MATCH | DRIFT | ORG_A_ONLY | ORG_B_ONLY
 *       orgA: { value: "Picklist (5 values)", details: {...} },
 *       orgB: { value: "Picklist (7 values)", details: {...} },
 *       severity: "medium",
 *       driftReason: "Value count mismatch"
 *     }
 *   ],
 *   generatedAt: "2026-01-26T..."
 * }
 */
class DiffTable {
    constructor(containerId, options = {}) {
        this.container = document.getElementById(containerId);
        this.options = {
            orgAName: options.orgAName || 'Org A',
            orgBName: options.orgBName || 'Org B',
            showSummary: options.showSummary !== false,
            showFilters: options.showFilters !== false,
            collapsibleCategories: options.collapsibleCategories !== false,
            onExport: options.onExport || null,
            onRowClick: options.onRowClick || null
        };

        this.data = null;
        this.filteredItems = [];
        this.filters = {
            status: 'all',
            category: 'all',
            search: ''
        };
        this.expandedCategories = new Set();

        if (this.container) {
            this.init();
        }
    }

    init() {
        this.container.innerHTML = this.getTemplate();
        this.cacheElements();
        this.wireEvents();
    }

    getTemplate() {
        return `
            <div class="diff-table-wrapper">
                <!-- Summary Bar -->
                ${this.options.showSummary ? `
                <div class="dt-summary-bar">
                    <div class="dt-summary-stat match">
                        <span class="dt-stat-value" data-stat="match">--</span>
                        <span class="dt-stat-label">Match</span>
                    </div>
                    <div class="dt-summary-stat drift">
                        <span class="dt-stat-value" data-stat="drift">--</span>
                        <span class="dt-stat-label">Drift</span>
                    </div>
                    <div class="dt-summary-stat org-a">
                        <span class="dt-stat-value" data-stat="orgAOnly">--</span>
                        <span class="dt-stat-label" data-label="orgAOnly">${this.options.orgAName} Only</span>
                    </div>
                    <div class="dt-summary-stat org-b">
                        <span class="dt-stat-value" data-stat="orgBOnly">--</span>
                        <span class="dt-stat-label" data-label="orgBOnly">${this.options.orgBName} Only</span>
                    </div>
                    <div class="dt-summary-stat overlap">
                        <span class="dt-stat-value" data-stat="overlap">--%</span>
                        <span class="dt-stat-label">Overlap</span>
                    </div>
                </div>
                ` : ''}

                <!-- Filter Bar -->
                ${this.options.showFilters ? `
                <div class="dt-filter-bar">
                    <select class="dt-filter-select" data-filter="status">
                        <option value="all">All Status</option>
                        <option value="DRIFT">Drift Only</option>
                        <option value="MATCH">Match Only</option>
                        <option value="ORG_A_ONLY">${this.options.orgAName} Only</option>
                        <option value="ORG_B_ONLY">${this.options.orgBName} Only</option>
                    </select>
                    <select class="dt-filter-select" data-filter="category">
                        <option value="all">All Categories</option>
                    </select>
                    <input type="text" class="dt-filter-search" data-filter="search" placeholder="Search...">
                    <button class="dt-btn dt-btn-expand-all">Expand All</button>
                    <button class="dt-btn dt-btn-collapse-all">Collapse All</button>
                </div>
                ` : ''}

                <!-- Table -->
                <div class="dt-table-container">
                    <table class="dt-table">
                        <thead>
                            <tr>
                                <th class="dt-col-expand"></th>
                                <th class="dt-col-item">Item</th>
                                <th class="dt-col-org-a">${this.options.orgAName}</th>
                                <th class="dt-col-org-b">${this.options.orgBName}</th>
                                <th class="dt-col-status">Status</th>
                            </tr>
                        </thead>
                        <tbody class="dt-tbody"></tbody>
                    </table>
                </div>

                <!-- States -->
                <div class="dt-state dt-loading">
                    <div class="dt-spinner"></div>
                    <p>Loading comparison data...</p>
                </div>
                <div class="dt-state dt-empty" style="display:none;">
                    <p>No items to display</p>
                </div>
            </div>
        `;
    }

    cacheElements() {
        this.els = {
            summary: this.container.querySelectorAll('[data-stat]'),
            summaryLabels: this.container.querySelectorAll('[data-label]'),
            statusFilter: this.container.querySelector('[data-filter="status"]'),
            categoryFilter: this.container.querySelector('[data-filter="category"]'),
            searchFilter: this.container.querySelector('[data-filter="search"]'),
            expandAllBtn: this.container.querySelector('.dt-btn-expand-all'),
            collapseAllBtn: this.container.querySelector('.dt-btn-collapse-all'),
            tableContainer: this.container.querySelector('.dt-table-container'),
            table: this.container.querySelector('.dt-table'),
            tbody: this.container.querySelector('.dt-tbody'),
            loading: this.container.querySelector('.dt-loading'),
            empty: this.container.querySelector('.dt-empty')
        };
    }

    wireEvents() {
        // Filters
        this.els.statusFilter?.addEventListener('change', (e) => {
            this.filters.status = e.target.value;
            this.applyFilters();
        });

        this.els.categoryFilter?.addEventListener('change', (e) => {
            this.filters.category = e.target.value;
            this.applyFilters();
        });

        this.els.searchFilter?.addEventListener('input', (e) => {
            this.filters.search = e.target.value.toLowerCase().trim();
            this.applyFilters();
        });

        // Expand/Collapse
        this.els.expandAllBtn?.addEventListener('click', () => this.expandAll());
        this.els.collapseAllBtn?.addEventListener('click', () => this.collapseAll());
    }

    // Public API
    setOrgNames(orgAName, orgBName) {
        this.options.orgAName = orgAName;
        this.options.orgBName = orgBName;

        // Update headers
        const headerA = this.container.querySelector('.dt-col-org-a');
        const headerB = this.container.querySelector('.dt-col-org-b');
        if (headerA) headerA.textContent = orgAName;
        if (headerB) headerB.textContent = orgBName;

        // Update labels
        this.els.summaryLabels.forEach(el => {
            const label = el.dataset.label;
            if (label === 'orgAOnly') el.textContent = `${orgAName} Only`;
            if (label === 'orgBOnly') el.textContent = `${orgBName} Only`;
        });
    }

    showLoading() {
        this.els.loading.style.display = 'flex';
        this.els.empty.style.display = 'none';
        this.els.tableContainer.style.display = 'none';
    }

    render(diffData) {
        this.data = diffData;
        this.filteredItems = diffData.items || [];

        // Update summary
        this.updateSummary(diffData.summary);

        // Populate category filter
        this.populateCategoryFilter(diffData.items);

        // Render table
        this.renderTable(diffData.items);

        // Show table
        this.els.loading.style.display = 'none';

        if (this.filteredItems.length > 0) {
            this.els.tableContainer.style.display = 'block';
            this.els.empty.style.display = 'none';
        } else {
            this.els.tableContainer.style.display = 'none';
            this.els.empty.style.display = 'flex';
        }
    }

    updateSummary(summary) {
        if (!summary) return;

        this.els.summary.forEach(el => {
            const stat = el.dataset.stat;
            if (stat === 'match') el.textContent = summary.matchCount || 0;
            if (stat === 'drift') el.textContent = summary.driftCount || 0;
            if (stat === 'orgAOnly') el.textContent = summary.orgAOnlyCount || 0;
            if (stat === 'orgBOnly') el.textContent = summary.orgBOnlyCount || 0;
            if (stat === 'overlap') el.textContent = (summary.overlapPercent || 0) + '%';
        });
    }

    populateCategoryFilter(items) {
        if (!this.els.categoryFilter || !items) return;

        const categories = [...new Set(items.map(item => item.parentKey || item.category || 'Other'))].sort();

        this.els.categoryFilter.innerHTML = '<option value="all">All Categories</option>';
        categories.forEach(cat => {
            const option = document.createElement('option');
            option.value = cat;
            option.textContent = cat;
            this.els.categoryFilter.appendChild(option);
        });
    }

    renderTable(items) {
        if (!items) return;

        const grouped = this.groupByCategory(items);
        let html = '';

        for (const [category, categoryItems] of Object.entries(grouped)) {
            const isExpanded = this.expandedCategories.has(category);
            const collapsedClass = isExpanded ? '' : 'dt-collapsed';

            // Category summary
            const summary = this.getCategorySummary(categoryItems);

            // Category row
            html += `
                <tr class="dt-category-row ${collapsedClass}" data-category="${this.escapeHtml(category)}">
                    <td><i class="dt-expand-icon"></i></td>
                    <td colspan="3">
                        <strong>${this.escapeHtml(category)}</strong>
                        <span class="dt-category-count">${categoryItems.length}</span>
                    </td>
                    <td>${this.renderMiniSummary(summary)}</td>
                </tr>
            `;

            // Item rows
            for (const item of categoryItems) {
                const hiddenClass = isExpanded ? '' : 'dt-hidden';
                html += this.renderItemRow(item, category, hiddenClass);
            }
        }

        this.els.tbody.innerHTML = html;

        // Wire category click
        this.els.tbody.querySelectorAll('.dt-category-row').forEach(row => {
            row.addEventListener('click', () => this.toggleCategory(row.dataset.category));
        });

        // Wire item click
        if (this.options.onRowClick) {
            this.els.tbody.querySelectorAll('.dt-item-row').forEach(row => {
                row.addEventListener('click', () => {
                    const key = row.dataset.key;
                    const item = this.data.items.find(i => i.key === key);
                    if (item) this.options.onRowClick(item);
                });
            });
        }
    }

    groupByCategory(items) {
        const grouped = {};
        for (const item of items) {
            const cat = item.parentKey || item.category || 'Other';
            if (!grouped[cat]) grouped[cat] = [];
            grouped[cat].push(item);
        }
        return Object.fromEntries(Object.entries(grouped).sort());
    }

    getCategorySummary(items) {
        return {
            match: items.filter(i => i.status === 'MATCH').length,
            drift: items.filter(i => i.status === 'DRIFT').length,
            orgAOnly: items.filter(i => i.status === 'ORG_A_ONLY').length,
            orgBOnly: items.filter(i => i.status === 'ORG_B_ONLY').length
        };
    }

    renderMiniSummary(summary) {
        let html = '';
        if (summary.drift > 0) html += `<span class="dt-badge dt-badge-drift">${summary.drift}</span>`;
        if (summary.orgAOnly > 0) html += `<span class="dt-badge dt-badge-org-a">${summary.orgAOnly}</span>`;
        if (summary.orgBOnly > 0) html += `<span class="dt-badge dt-badge-org-b">${summary.orgBOnly}</span>`;
        if (!html) html = `<span class="dt-badge dt-badge-match">${summary.match}</span>`;
        return html;
    }

    renderItemRow(item, category, hiddenClass) {
        const key = item.key || '';
        const status = item.status || 'MATCH';
        const orgA = item.orgA?.value || '-';
        const orgB = item.orgB?.value || '-';
        const driftReason = item.driftReason || '';

        return `
            <tr class="dt-item-row ${hiddenClass}" data-category="${this.escapeHtml(category)}" data-status="${status}" data-key="${this.escapeHtml(key)}">
                <td></td>
                <td class="dt-item-key">
                    ${this.escapeHtml(key)}
                    ${driftReason ? `<div class="dt-drift-reason">${this.escapeHtml(driftReason)}</div>` : ''}
                </td>
                <td class="dt-item-value ${orgA === '-' ? 'dt-empty' : ''}">${this.escapeHtml(orgA)}</td>
                <td class="dt-item-value ${orgB === '-' ? 'dt-empty' : ''}">${this.escapeHtml(orgB)}</td>
                <td><span class="dt-badge dt-badge-${status.toLowerCase().replace('_', '-')}">${this.formatStatus(status)}</span></td>
            </tr>
        `;
    }

    formatStatus(status) {
        switch (status) {
            case 'MATCH': return 'Match';
            case 'DRIFT': return 'Drift';
            case 'ORG_A_ONLY': return 'A Only';
            case 'ORG_B_ONLY': return 'B Only';
            default: return status;
        }
    }

    toggleCategory(category) {
        if (this.expandedCategories.has(category)) {
            this.expandedCategories.delete(category);
        } else {
            this.expandedCategories.add(category);
        }

        const categoryRow = this.els.tbody.querySelector(`.dt-category-row[data-category="${CSS.escape(category)}"]`);
        const itemRows = this.els.tbody.querySelectorAll(`.dt-item-row[data-category="${CSS.escape(category)}"]`);

        if (categoryRow) {
            categoryRow.classList.toggle('dt-collapsed', !this.expandedCategories.has(category));
        }

        itemRows.forEach(row => {
            row.classList.toggle('dt-hidden', !this.expandedCategories.has(category));
        });

        this.applyFilters();
    }

    expandAll() {
        this.els.tbody.querySelectorAll('.dt-category-row').forEach(row => {
            this.expandedCategories.add(row.dataset.category);
            row.classList.remove('dt-collapsed');
        });
        this.els.tbody.querySelectorAll('.dt-item-row').forEach(row => {
            row.classList.remove('dt-hidden');
        });
        this.applyFilters();
    }

    collapseAll() {
        this.expandedCategories.clear();
        this.els.tbody.querySelectorAll('.dt-category-row').forEach(row => {
            row.classList.add('dt-collapsed');
        });
        this.els.tbody.querySelectorAll('.dt-item-row').forEach(row => {
            row.classList.add('dt-hidden');
        });
    }

    applyFilters() {
        const { status, category, search } = this.filters;

        this.els.tbody.querySelectorAll('.dt-item-row').forEach(row => {
            const rowCategory = row.dataset.category;
            const rowStatus = row.dataset.status;
            const rowText = row.textContent.toLowerCase();

            if (!this.expandedCategories.has(rowCategory)) {
                row.classList.add('dt-hidden');
                return;
            }

            let visible = true;

            if (status !== 'all' && rowStatus !== status) visible = false;
            if (category !== 'all' && rowCategory !== category) visible = false;
            if (search && !rowText.includes(search)) visible = false;

            row.classList.toggle('dt-hidden', !visible);
        });
    }

    // Export data
    getData() {
        return this.data;
    }

    getFilteredData() {
        if (!this.data?.items) return [];

        return this.data.items.filter(item => {
            const cat = item.parentKey || item.category || 'Other';
            const itemText = (item.key + (item.orgA?.value || '') + (item.orgB?.value || '')).toLowerCase();

            if (this.filters.status !== 'all' && item.status !== this.filters.status) return false;
            if (this.filters.category !== 'all' && cat !== this.filters.category) return false;
            if (this.filters.search && !itemText.includes(this.filters.search)) return false;

            return true;
        });
    }

    escapeHtml(text) {
        const div = document.createElement('div');
        div.textContent = text || '';
        return div.innerHTML;
    }
}

// Export for use in other modules
if (typeof window !== 'undefined') {
    window.DiffTable = DiffTable;
}
