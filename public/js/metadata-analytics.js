// Metadata Analytics - Command Center
// AI-powered org intelligence with 4-tier intent detection
// VERSION: 2024-11-28-v2 - Debug version

console.log("=== METADATA ANALYTICS JS LOADED (v2) ===");

// Available commands cache
let availableCommands = [];
let currentPersona = "architect";
let cachedMetrics = null; // All metrics loaded once

// Persona configurations - intelligent metrics, not just counts
const personaConfig = {
  architect: {
    title: "Architect",
    subtitle: "Org Health & Risk",
    metrics: [
      { label: "Debt Score", key: "debtScore", type: "score" },
      { label: "High Coupling", key: "highCouplingCount", type: "risk" },
      { label: "Hotspot Objects", key: "hotspotCount", type: "risk" },
      { label: "Total Automation", key: "automationCount", type: "count" },
    ],
    quickActions: [
      { cmd: "/debt", label: "Technical Debt Analysis" },
      { cmd: "/coupling", label: "High Coupling Components" },
      { cmd: "/hotspots", label: "Automation Hotspots" },
      { cmd: "/blast Lead.Status", label: "Blast Radius Example" },
    ],
    suggestions: [
      "What is my biggest technical debt?",
      "Show high coupling components",
      "What objects have too much automation?",
      "What breaks if I change Lead.Status?",
    ],
  },
  admin: {
    title: "Admin",
    subtitle: "Operations & Cleanup",
    metrics: [
      { label: "Inactive Refs", key: "inactiveUserRefs", type: "cleanup" },
      { label: "Workflows", key: "workflowCount", type: "count" },
      { label: "To Migrate", key: "workflowsToMigrate", type: "action" },
      { label: "Profiles", key: "profileCount", type: "count" },
    ],
    quickActions: [
      { cmd: "/inactive-users", label: "Find Inactive User Refs" },
      { cmd: "/consolidate Lead", label: "Consolidate Lead Workflows" },
      { cmd: "/workflows", label: "All Workflows" },
      { cmd: "/permissions", label: "Permission Analysis" },
    ],
    suggestions: [
      "Which workflows reference inactive users?",
      "What workflows can be consolidated?",
      "Show automation on Lead object",
      "Who has admin access?",
    ],
  },
  developer: {
    title: "Developer",
    subtitle: "Code & Impact",
    metrics: [
      { label: "Apex Issues", key: "apexIssues", type: "risk" },
      { label: "Apex Classes", key: "apexCount", type: "count" },
      { label: "Triggers", key: "triggerCount", type: "count" },
      { label: "Validation Rules", key: "validationCount", type: "count" },
    ],
    quickActions: [
      { cmd: "/apex", label: "Apex Code Quality" },
      { cmd: "/triggers", label: "Trigger Analysis" },
      { cmd: "/impact Lead.Status", label: "Impact Analysis" },
      { cmd: "/validation Lead", label: "Validation Rules" },
    ],
    suggestions: [
      "What Apex has SOQL in loops?",
      "What depends on Lead.Status field?",
      "Show triggers on Account",
      "What validation rules affect Lead?",
    ],
  },
};

/**
 * Initialize Command Center on page load
 */
document.addEventListener("DOMContentLoaded", async function () {
  console.log("DOMContentLoaded fired");

  const queryInput = document.getElementById("metadataQuery");
  console.log("metadataQuery input found:", !!queryInput);

  if (queryInput) {
    console.log("Adding event listeners to input");
    // Enter to submit
    queryInput.addEventListener("keypress", function (e) {
      console.log("Keypress:", e.key);
      if (e.key === "Enter") {
        e.preventDefault();
        console.log("Enter pressed - calling executeMetadataQuery");
        executeMetadataQuery();
      }
    });

    // Show command dropdown when typing /
    queryInput.addEventListener("input", function (e) {
      handleInputChange(e.target.value);
    });

    // Hide dropdown when clicking outside
    document.addEventListener("click", function (e) {
      if (!e.target.closest(".smart-input-container")) {
        hideCommandDropdown();
      }
    });
  }

  // Load available commands
  await loadAvailableCommands();

  // Initialize persona view (without loading metrics yet)
  setPersona("architect", false);

  // Listen for org selector changes
  const orgSelector = document.getElementById("orgSelector");
  if (orgSelector) {
    orgSelector.addEventListener("change", () => {
      updateOrgDisplay();
      loadPersonaMetrics();
    });
  }

  // Wait for org to be loaded by dashboard.js, then initialize metrics
  waitForOrg();
});

/**
 * Wait for org selector to be populated by dashboard.js
 */
function waitForOrg() {
  const orgSelector = document.getElementById("orgSelector");

  // Check immediately if org is already loaded
  if (
    orgSelector &&
    orgSelector.value &&
    !orgSelector.value.includes("Loading")
  ) {
    updateOrgDisplay();
    loadPersonaMetrics();
    return;
  }

  // Poll until org is loaded (dashboard.js loads it)
  let attempts = 0;
  const maxAttempts = 30; // 15 seconds max

  const checkInterval = setInterval(() => {
    attempts++;
    const org = orgSelector?.value;

    if (
      org &&
      org.length > 10 &&
      !org.includes("Loading") &&
      !org.includes("No orgs")
    ) {
      clearInterval(checkInterval);
      updateOrgDisplay();
      loadPersonaMetrics();
    } else if (attempts >= maxAttempts) {
      clearInterval(checkInterval);
      console.warn("Org selector not populated after 15s");
      updateOrgDisplay();
    }
  }, 500);
}

/**
 * Update org display in Org Pulse header - uses org name instead of ID
 */
function updateOrgDisplay() {
  const orgSelector = document.getElementById("orgSelector");
  const pulseOrgId = document.getElementById("pulseOrgId");

  // Get org name from selected option text, fallback to value (ID)
  const selectedOption = orgSelector?.options[orgSelector?.selectedIndex];
  const orgName = selectedOption?.text;
  const orgId = orgSelector?.value;

  if (pulseOrgId) {
    if (
      orgName &&
      !orgName.includes("Loading") &&
      !orgName.includes("No orgs")
    ) {
      // Use org name directly (no truncation needed for names)
      pulseOrgId.textContent = orgName;
    } else if (orgId && orgId.length > 10) {
      pulseOrgId.textContent = orgId.substring(0, 15) + "...";
    } else {
      pulseOrgId.textContent = "No org connected";
    }
  }
}

/**
 * Set active persona and update UI
 * @param {string} persona - The persona to activate
 * @param {boolean} loadMetrics - Whether to load metrics (default true)
 */
function setPersona(persona, loadMetrics = true) {
  currentPersona = persona;
  const config = personaConfig[persona];
  if (!config) return;

  // Update active button
  document.querySelectorAll(".persona-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.persona === persona);
  });

  // Update title
  const titleEl = document.getElementById("pulseTitle");
  if (titleEl) titleEl.textContent = config.title;

  // Render metrics grid with placeholders
  renderMetricsGrid(config.metrics);

  // Render quick actions
  renderQuickActions(config.quickActions);

  // Render suggestions
  renderPersonaSuggestions(config.suggestions);

  // Load real metric values if requested
  if (loadMetrics) {
    loadPersonaMetrics();
  }
}

/**
 * Render metrics grid for persona with type-based styling
 */
function renderMetricsGrid(metrics) {
  const grid = document.getElementById("pulseGrid");
  if (!grid) return;

  grid.innerHTML = metrics
    .map(
      (m) => `
        <div class="pulse-item pulse-${m.type || "count"}">
            <div class="pulse-value" id="metric-${m.key}">-</div>
            <div class="pulse-label">${m.label}</div>
        </div>
    `,
    )
    .join("");
}

/**
 * Render quick actions for persona
 */
function renderQuickActions(actions) {
  const container = document.querySelector(
    "#quickActionsPanel .quick-actions-list",
  );
  if (!container) return;

  container.innerHTML = actions
    .map(
      (a) => `
        <div class="quick-action" onclick="quickQuery('${a.cmd}')">
            <code>${a.cmd}</code>
            <span class="action-label">${a.label}</span>
        </div>
    `,
    )
    .join("");
}

/**
 * Render suggestions for persona
 */
function renderPersonaSuggestions(suggestions) {
  const container = document.querySelector(
    "#suggestionsPanel .suggestions-row",
  );
  if (!container) return;

  container.innerHTML = suggestions
    .map(
      (s) => `
        <div class="suggestion-chip" onclick="quickQuery('${s}')">${s}</div>
    `,
    )
    .join("");
}

/**
 * Load ALL metrics once from pulse API, then display from cache
 */
async function loadPersonaMetrics() {
  const orgSelector = document.getElementById("orgSelector");
  const orgId = orgSelector?.value;
  const lastUpdated = document.getElementById("pulseLastUpdated");

  // Validate org
  if (
    !orgId ||
    orgId.length < 10 ||
    orgId.includes("Loading") ||
    orgId.includes("No orgs")
  ) {
    displayMetrics({});
    return;
  }

  // If we have cached metrics, just display them (INSTANT)
  if (cachedMetrics && cachedMetrics.orgId === orgId) {
    displayMetrics(cachedMetrics.metrics);
    if (lastUpdated) lastUpdated.textContent = `${cachedMetrics.duration}ms`;
    return;
  }

  // First load - fetch from API
  if (lastUpdated) lastUpdated.textContent = "...";

  try {
    const response = await fetch("/api/analytics/pulse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ orgId }),
    });

    const data = await response.json();

    if (data.success && data.metrics) {
      // Cache it
      cachedMetrics = {
        orgId,
        metrics: data.metrics,
        duration: data.duration || 0,
        timestamp: Date.now(),
      };

      displayMetrics(data.metrics);
      if (lastUpdated) lastUpdated.textContent = `${data.duration}ms`;
    } else {
      displayMetrics({});
      if (lastUpdated) lastUpdated.textContent = "Error";
    }
  } catch (error) {
    console.error("Failed to load metrics:", error);
    displayMetrics({});
    if (lastUpdated) lastUpdated.textContent = "Offline";
  }
}

/**
 * Display metrics for current persona from cache - INSTANT
 */
function displayMetrics(allMetrics) {
  const config = personaConfig[currentPersona];
  if (!config) return;

  config.metrics.forEach((m) => {
    const el = document.getElementById(`metric-${m.key}`);
    if (el) {
      const val = allMetrics[m.key];
      if (typeof val === "number") {
        el.textContent = val.toLocaleString();
      } else {
        el.textContent = val ?? "0";
      }
    }
  });
}

/**
 * Load available commands from API
 */
async function loadAvailableCommands() {
  try {
    const response = await fetch("/api/analytics/intents");
    const data = await response.json();

    if (data.success && data.intents) {
      // Filter to slash commands only for dropdown
      availableCommands = data.intents
        .filter((i) => i.triggers?.some((t) => t.startsWith("/")))
        .map((i) => ({
          command: i.triggers.find((t) => t.startsWith("/")),
          description: i.description || i.id,
          id: i.id,
        }));
    }
  } catch (error) {
    console.error("Failed to load commands:", error);
  }
}

/**
 * Handle input changes - show/hide command dropdown
 */
function handleInputChange(value) {
  const dropdown = document.getElementById("commandDropdown");

  if (value.startsWith("/")) {
    const searchTerm = value.toLowerCase();
    const filtered = availableCommands.filter(
      (cmd) =>
        cmd.command.toLowerCase().includes(searchTerm) ||
        cmd.description.toLowerCase().includes(searchTerm),
    );

    if (filtered.length > 0) {
      showCommandDropdown(filtered);
    } else {
      hideCommandDropdown();
    }
  } else {
    hideCommandDropdown();
  }
}

/**
 * Show command dropdown with filtered commands
 */
function showCommandDropdown(commands) {
  const dropdown = document.getElementById("commandDropdown");
  if (!dropdown) return;

  dropdown.innerHTML = commands
    .map(
      (cmd) => `
        <div class="command-item" onclick="selectCommand('${cmd.command}')">
            <code>${cmd.command}</code>
            <span class="desc">${cmd.description}</span>
        </div>
    `,
    )
    .join("");

  dropdown.classList.add("show");
}

/**
 * Hide command dropdown
 */
function hideCommandDropdown() {
  const dropdown = document.getElementById("commandDropdown");
  if (dropdown) {
    dropdown.classList.remove("show");
  }
}

/**
 * Select a command from dropdown
 */
function selectCommand(command) {
  const input = document.getElementById("metadataQuery");
  if (input) {
    input.value = command;
    hideCommandDropdown();
    input.focus();
  }
}

/**
 * Execute metadata query via 4-Tier Intent Detection System
 */
async function executeMetadataQuery() {
  console.log("executeMetadataQuery called");

  const queryInput = document.getElementById("metadataQuery");
  const query = queryInput?.value?.trim();

  console.log("Query:", query, "Input element:", !!queryInput);

  if (!query) {
    console.log("No query, returning");
    return;
  }

  // Get orgId from org selector
  const orgSelector = document.getElementById("orgSelector");
  const orgId = orgSelector?.value;

  if (!orgId) {
    showMetadataError("Please select an organization first");
    return;
  }

  // Show loading overlay
  const loadingOverlay = document.getElementById("metadataQueryStatus");
  const statusText = document.getElementById("metadataQueryStatusText");

  if (loadingOverlay) loadingOverlay.classList.add("show");
  if (statusText) statusText.textContent = "Analyzing...";

  const startTime = performance.now();

  try {
    const response = await fetch("/api/analytics/query", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, orgId }),
    });

    const result = await response.json();
    const duration =
      result.processingTime || Math.round(performance.now() - startTime);

    console.log("Query Result:", result);

    // Hide loading
    if (loadingOverlay) loadingOverlay.classList.remove("show");

    if (result.success) {
      renderMetadataResponse(result, query, duration);
    } else {
      showMetadataError(result.error || "Query failed");
    }
  } catch (error) {
    console.error("Query error:", error);
    if (loadingOverlay) loadingOverlay.classList.remove("show");
    showMetadataError(`Connection error: ${error.message}`);
  }
}

/**
 * Quick query - set input and execute
 */
function quickQuery(queryText) {
  const input = document.getElementById("metadataQuery");
  if (input) {
    input.value = queryText;
    executeMetadataQuery();
  }
}

/**
 * Render query response
 */
function renderMetadataResponse(data, query, duration) {
  console.log("renderMetadataResponse called", { data, query, duration });

  const container = document.getElementById("metadataResponseContainer");
  const contentDiv = document.getElementById("metadataResponseContent");
  const titleEl = document.getElementById("resultsTitle");

  console.log(
    "Container found:",
    !!container,
    "ContentDiv found:",
    !!contentDiv,
  );

  if (!container || !contentDiv) {
    console.error(
      "MISSING ELEMENTS - container:",
      container,
      "contentDiv:",
      contentDiv,
    );
    alert("ERROR: Results container not found in HTML!");
    return;
  }

  // Show results container
  container.classList.add("show");

  // Set title based on query
  if (titleEl) {
    titleEl.textContent = query.startsWith("/")
      ? query
      : `"${query.substring(0, 50)}${query.length > 50 ? "..." : ""}"`;
  }

  // Update badges
  updateMetadataBadges(data, duration);

  // Scroll to results
  setTimeout(() => {
    container.scrollIntoView({ behavior: "smooth", block: "start" });
  }, 100);

  // Clear and render content
  contentDiv.innerHTML = "";

  const result = data.result;
  const executionMode = data.executionMode;

  console.log("Rendering response:", { executionMode, result, data });

  // Smart render based on data type
  try {
    const html = smartRender(result?.data || result || data);
    contentDiv.innerHTML = html;
  } catch (err) {
    console.error("Render error, showing JSON:", err);
    contentDiv.innerHTML = `<pre style="color: rgba(255,255,255,0.8); background: rgba(0,0,0,0.2); padding: 16px; border-radius: 8px; overflow-x: auto; max-height: 600px;">${JSON.stringify(data, null, 2)}</pre>`;
  }

  // Render suggestions
  renderSuggestions(result?.suggestions || data.suggestions);
}

/**
 * Check if data has displayable content
 */
function hasDisplayableData(data) {
  if (!data) return false;
  if (typeof data === "string") return data.length > 0;
  if (Array.isArray(data)) return data.length > 0;
  if (typeof data === "object") {
    const keys = Object.keys(data).filter((k) => !k.startsWith("_"));
    return (
      keys.length > 0 &&
      keys.some((k) => {
        const val = data[k];
        return val !== null && val !== undefined && val !== "";
      })
    );
  }
  return true;
}

/**
 * Render data response - SMART RENDERING based on data shape
 */
function renderDataResponse(container, data) {
  if (!data) {
    container.innerHTML =
      '<p style="color: rgba(255,255,255,0.6);">No data returned</p>';
    return;
  }

  // Check if data is empty object
  if (typeof data === "object" && !Array.isArray(data)) {
    const keys = Object.keys(data).filter((k) => !k.startsWith("_"));
    const hasContent = keys.some((k) => {
      const val = data[k];
      if (val === null || val === undefined) return false;
      if (typeof val === "object" && Object.keys(val).length === 0)
        return false;
      if (Array.isArray(val) && val.length === 0) return false;
      return true;
    });
    if (!hasContent) {
      // Empty object - show as JSON to be transparent
      container.innerHTML = `<pre style="color: rgba(255,255,255,0.8); background: rgba(0,0,0,0.2); padding: 16px; border-radius: 8px;">${JSON.stringify(data, null, 2)}</pre>`;
      return;
    }
  }

  // Detect data shape and render appropriately
  const html = detectAndRender(data);
  container.innerHTML = html;
}

/**
 * Detect data shape and choose appropriate renderer
 */
function detectAndRender(data) {
  // 1. Risk/Score data - show as gauge
  if (data.riskScore || data.score !== undefined) {
    return renderScoreCard(data);
  }

  // 2. Stats object - show as stat cards
  if (data.stats || (typeof data === "object" && hasStatLikeKeys(data))) {
    return renderStatCards(data.stats || data);
  }

  // 3. Has byType/byObject aggregations - show as breakdown
  if (data.byType || data.byObject || data.breakdown) {
    return renderBreakdown(data);
  }

  // 4. Array of objects - smart table
  if (Array.isArray(data)) {
    return renderSmartList(data);
  }

  // 5. Comparison data
  if (data.comparison || (data.left && data.right)) {
    return renderComparison(data);
  }

  // 6. Has nested data sections
  if (typeof data === "object" && Object.keys(data).length > 0) {
    return renderSections(data);
  }

  // Fallback - formatted JSON
  return `<pre class="json-display">${JSON.stringify(data, null, 2)}</pre>`;
}

/**
 * Check if object has stat-like keys (counts, totals, etc.)
 */
function hasStatLikeKeys(obj) {
  const statPatterns = /count|total|sum|avg|max|min|percent|rate|score/i;
  return Object.keys(obj).some((k) => statPatterns.test(k));
}

/**
 * Render score/risk as visual gauge
 */
function renderScoreCard(data) {
  const score = data.riskScore?.score ?? data.score ?? 0;
  const level = data.riskScore?.level ?? data.level ?? getScoreLevel(score);
  const label = data.riskScore?.label ?? data.label ?? "Score";

  const colors = {
    low: "#69f0ae",
    medium: "#ffc107",
    high: "#ff5252",
    critical: "#d32f2f",
  };
  const color = colors[level] || "#667eea";

  let details = "";
  if (data.summary || data.breakdown || data.details) {
    const extra = data.summary || data.breakdown || data.details;
    details = `
            <div class="score-details">
                ${typeof extra === "object" ? renderStatCards(extra) : `<p>${extra}</p>`}
            </div>
        `;
  }

  return `
        <div class="score-card">
            <div class="score-value" style="color: ${color};">${score}</div>
            <div class="score-level">${level.toUpperCase()} ${label}</div>
            ${details}
        </div>
        <style>
            .score-card { text-align: center; padding: 24px; }
            .score-value { font-size: 4.5rem; font-weight: 700; line-height: 1; }
            .score-level { font-size: 1rem; color: rgba(255,255,255,0.6); margin-top: 8px; letter-spacing: 1px; }
            .score-details { margin-top: 24px; text-align: left; }
        </style>
    `;
}

function getScoreLevel(score) {
  if (score >= 80) return "critical";
  if (score >= 60) return "high";
  if (score >= 40) return "medium";
  return "low";
}

/**
 * Render stats as cards grid
 */
function renderStatCards(stats) {
  if (!stats || typeof stats !== "object") return "";

  const entries = Object.entries(stats).filter(
    ([k, v]) => typeof v === "number" || typeof v === "string",
  );

  if (entries.length === 0) return "";

  return `
        <div class="stat-grid">
            ${entries
              .map(
                ([key, value]) => `
                <div class="stat-card">
                    <div class="stat-value">${formatValue(value)}</div>
                    <div class="stat-label">${formatLabel(key)}</div>
                </div>
            `,
              )
              .join("")}
        </div>
        <style>
            .stat-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 16px; }
            .stat-card { background: rgba(255,255,255,0.05); border-radius: 12px; padding: 20px; text-align: center; }
            .stat-value { font-size: 2rem; font-weight: 700; color: #667eea; }
            .stat-label { font-size: 0.85rem; color: rgba(255,255,255,0.6); margin-top: 8px; text-transform: capitalize; }
        </style>
    `;
}

/**
 * Render breakdown (byType, byObject, etc.)
 */
function renderBreakdown(data) {
  let html = "";

  // Stats first if present
  if (data.stats) {
    html += renderStatCards(data.stats);
  }

  // Render each breakdown
  const breakdowns = [
    "byType",
    "byObject",
    "byProfile",
    "breakdown",
    "topObjects",
  ];
  breakdowns.forEach((key) => {
    if (data[key]) {
      html += renderBreakdownSection(key, data[key]);
    }
  });

  return html || renderSections(data);
}

function renderBreakdownSection(title, items) {
  if (!items || (Array.isArray(items) && items.length === 0)) return "";

  const itemsArray = Array.isArray(items)
    ? items
    : Object.entries(items).map(([k, v]) => ({ name: k, ...v }));

  return `
        <div class="breakdown-section">
            <h4 class="breakdown-title">${formatLabel(title)}</h4>
            <div class="breakdown-list">
                ${itemsArray
                  .slice(0, 10)
                  .map((item) => {
                    const name =
                      item.name ||
                      item.type ||
                      item.object ||
                      Object.values(item)[0];
                    const count =
                      item.count ||
                      item.total ||
                      item.value ||
                      Object.values(item).find((v) => typeof v === "number") ||
                      0;
                    return `
                        <div class="breakdown-item">
                            <span class="item-name">${name}</span>
                            <span class="item-count">${formatValue(count)}</span>
                        </div>
                    `;
                  })
                  .join("")}
            </div>
        </div>
        <style>
            .breakdown-section { margin-top: 24px; }
            .breakdown-title { color: rgba(255,255,255,0.8); font-size: 0.9rem; margin-bottom: 12px; font-weight: 600; }
            .breakdown-list { background: rgba(255,255,255,0.03); border-radius: 8px; overflow: hidden; }
            .breakdown-item { display: flex; justify-content: space-between; padding: 12px 16px; border-bottom: 1px solid rgba(255,255,255,0.05); }
            .breakdown-item:last-child { border-bottom: none; }
            .item-name { color: rgba(255,255,255,0.9); }
            .item-count { color: #667eea; font-weight: 600; }
        </style>
    `;
}

/**
 * Render smart list/table for arrays
 */
function renderSmartList(items) {
  if (!items || items.length === 0) {
    return '<p style="color: rgba(255,255,255,0.6);">No items found</p>';
  }

  // Detect if items are simple or complex
  const firstItem = items[0];
  const isSimple = typeof firstItem !== "object";

  if (isSimple) {
    return `
            <div class="simple-list">
                ${items
                  .slice(0, 50)
                  .map((item) => `<div class="list-item">${item}</div>`)
                  .join("")}
                ${items.length > 50 ? `<div class="list-more">+${items.length - 50} more</div>` : ""}
            </div>
            <style>
                .simple-list { background: rgba(255,255,255,0.03); border-radius: 8px; }
                .list-item { padding: 10px 16px; border-bottom: 1px solid rgba(255,255,255,0.05); color: rgba(255,255,255,0.9); }
                .list-more { padding: 10px 16px; color: rgba(255,255,255,0.5); font-size: 0.9rem; }
            </style>
        `;
  }

  // Complex objects - render as cards or table
  const keys = Object.keys(firstItem).slice(0, 5); // Show first 5 columns

  return `
        <div class="data-table-container">
            <div class="data-count">${items.length} items</div>
            <table class="data-table">
                <thead>
                    <tr>${keys.map((k) => `<th>${formatLabel(k)}</th>`).join("")}</tr>
                </thead>
                <tbody>
                    ${items
                      .slice(0, 25)
                      .map(
                        (item) => `
                        <tr>${keys.map((k) => `<td>${formatCellValue(item[k])}</td>`).join("")}</tr>
                    `,
                      )
                      .join("")}
                </tbody>
            </table>
            ${items.length > 25 ? `<div class="table-more">Showing 25 of ${items.length} items</div>` : ""}
        </div>
        <style>
            .data-table-container { overflow-x: auto; }
            .data-count { color: rgba(255,255,255,0.5); font-size: 0.85rem; margin-bottom: 12px; }
            .data-table { width: 100%; border-collapse: collapse; }
            .data-table th { text-align: left; padding: 12px; background: rgba(255,255,255,0.05); color: rgba(255,255,255,0.7); font-size: 0.85rem; font-weight: 600; }
            .data-table td { padding: 12px; border-bottom: 1px solid rgba(255,255,255,0.05); color: rgba(255,255,255,0.9); font-size: 0.9rem; }
            .data-table tr:hover td { background: rgba(102,126,234,0.1); }
            .table-more { padding: 12px; color: rgba(255,255,255,0.5); font-size: 0.85rem; text-align: center; }
        </style>
    `;
}

/**
 * Render comparison (side by side)
 */
function renderComparison(data) {
  const left = data.left || data.profile1 || data.object1 || {};
  const right = data.right || data.profile2 || data.object2 || {};
  const leftName = data.leftName || left.name || "Left";
  const rightName = data.rightName || right.name || "Right";

  return `
        <div class="comparison">
            <div class="compare-col">
                <h4>${leftName}</h4>
                ${renderStatCards(left)}
            </div>
            <div class="compare-col">
                <h4>${rightName}</h4>
                ${renderStatCards(right)}
            </div>
        </div>
        <style>
            .comparison { display: grid; grid-template-columns: 1fr 1fr; gap: 24px; }
            .compare-col h4 { color: rgba(255,255,255,0.9); margin-bottom: 16px; text-align: center; }
        </style>
    `;
}

/**
 * Render object with multiple sections
 */
function renderSections(data) {
  let html = "";

  Object.entries(data).forEach(([key, value]) => {
    if (value === null || value === undefined) return;

    // Skip internal keys
    if (key.startsWith("_")) return;

    html += `<div class="data-section">`;
    html += `<h4 class="section-title">${formatLabel(key)}</h4>`;

    if (typeof value === "object" && !Array.isArray(value)) {
      html += renderStatCards(value);
    } else if (Array.isArray(value)) {
      html += renderSmartList(value);
    } else {
      html += `<div class="section-value">${formatValue(value)}</div>`;
    }

    html += `</div>`;
  });

  return (
    html +
    `
        <style>
            .data-section { margin-bottom: 24px; }
            .section-title { color: rgba(255,255,255,0.8); font-size: 0.9rem; margin-bottom: 12px; font-weight: 600; border-bottom: 1px solid rgba(255,255,255,0.1); padding-bottom: 8px; }
            .section-value { color: rgba(255,255,255,0.9); font-size: 1.1rem; }
        </style>
    `
  );
}

/**
 * Format helpers
 */
function formatValue(val) {
  if (typeof val === "number") {
    return val.toLocaleString();
  }
  if (typeof val === "boolean") {
    return val
      ? '<span style="color:#69f0ae;">Yes</span>'
      : '<span style="color:#ff5252;">No</span>';
  }
  return val ?? "-";
}

function formatLabel(key) {
  return key
    .replace(/([A-Z])/g, " $1")
    .replace(/[_-]/g, " ")
    .replace(/^./, (s) => s.toUpperCase())
    .trim();
}

function formatCellValue(val) {
  if (val === null || val === undefined) return "-";
  if (typeof val === "boolean") return val ? "✓" : "✗";
  if (typeof val === "object") return JSON.stringify(val).substring(0, 50);
  if (typeof val === "string" && val.length > 40)
    return val.substring(0, 40) + "...";
  return val;
}

/**
 * Render ReAct (AI reasoning) response
 */
function renderReActResponse(container, result) {
  let html = "";

  if (result.answer) {
    html += `<div class="markdown-content" style="color: rgba(255,255,255,0.9); line-height: 1.6;">${formatMarkdown(result.answer)}</div>`;
  }

  if (result.trace?.length > 0) {
    const toolCalls = result.trace.filter((t) => t.type === "tool_call");
    if (toolCalls.length > 0) {
      html += `
                <details style="margin-top: 16px;">
                    <summary style="cursor: pointer; color: rgba(255,255,255,0.5); font-size: 0.85rem;">
                        ${toolCalls.length} tool calls
                    </summary>
                    <div style="margin-top: 8px;">
                        ${toolCalls
                          .map(
                            (t) => `
                            <div style="padding: 8px 12px; background: rgba(0,0,0,0.2); border-radius: 6px; margin-bottom: 4px; font-size: 0.85rem;">
                                <code style="color: #667eea;">${t.step}</code>
                            </div>
                        `,
                          )
                          .join("")}
                    </div>
                </details>
            `;
    }
  }

  container.innerHTML = html;
}

/**
 * Render uiConfig-driven response - uses recipe hints
 */
function renderUIConfigResponse(container, uiConfig, data) {
  if (!uiConfig || !uiConfig.sections) {
    // No config - fall back to smart detection
    renderDataResponse(container, data);
    return;
  }

  let html = "";

  // Add title if present
  if (uiConfig.title) {
    html += `<h3 style="color: rgba(255,255,255,0.9); margin-bottom: 20px;">${uiConfig.title}</h3>`;
  }

  // Render each section based on type
  uiConfig.sections.forEach((section) => {
    const sectionData = resolveData(section.data, data);

    switch (section.type) {
      case "grid":
      case "summary":
        html += `<div class="ui-section">`;
        if (section.title)
          html += `<h4 class="section-header">${section.title}</h4>`;
        if (Array.isArray(sectionData)) {
          // Grid of label/value pairs
          html += `<div class="stat-grid">`;
          sectionData.forEach((item) => {
            const val = resolveData(item.value, data);
            html += `
                            <div class="stat-card">
                                <div class="stat-value">${formatValue(val)}</div>
                                <div class="stat-label">${item.label}</div>
                            </div>
                        `;
          });
          html += `</div>`;
        } else if (sectionData) {
          html += renderStatCards(sectionData);
        }
        html += `</div>`;
        break;

      case "chart":
        html += `<div class="ui-section">`;
        if (section.title)
          html += `<h4 class="section-header">${section.title}</h4>`;
        // Simple bar chart visualization
        if (Array.isArray(sectionData)) {
          html += renderSimpleBarChart(sectionData, section.chartType);
        }
        html += `</div>`;
        break;

      case "cards":
        html += `<div class="ui-section">`;
        if (section.title)
          html += `<h4 class="section-header">${section.title}</h4>`;
        if (Array.isArray(sectionData)) {
          html += renderBreakdownSection("", sectionData);
        }
        html += `</div>`;
        break;

      case "table":
      case "list":
        html += `<div class="ui-section">`;
        if (section.title)
          html += `<h4 class="section-header">${section.title}</h4>`;
        if (Array.isArray(sectionData)) {
          html += renderSmartList(sectionData);
        }
        html += `</div>`;
        break;

      default:
        // Unknown type - render data
        if (sectionData) {
          html += detectAndRender(sectionData);
        }
    }
  });

  html += `
        <style>
            .ui-section { margin-bottom: 24px; }
            .section-header { color: rgba(255,255,255,0.8); font-size: 0.95rem; margin-bottom: 16px; font-weight: 600; }
        </style>
    `;

  container.innerHTML = html;
}

/**
 * Resolve data reference (e.g., "$stats" -> data.stats)
 */
function resolveData(ref, data) {
  if (!ref) return null;
  if (typeof ref !== "string") return ref;
  if (!ref.startsWith("$")) return ref;

  const path = ref.substring(1); // Remove $
  return path.split(".").reduce((obj, key) => obj?.[key], data);
}

/**
 * Render simple bar chart
 */
function renderSimpleBarChart(items, chartType = "bar") {
  if (!items || items.length === 0) return "";

  // Find max value for scaling
  const values = items.map((item) => {
    const val =
      item.count ||
      item.total ||
      item.value ||
      Object.values(item).find((v) => typeof v === "number") ||
      0;
    return val;
  });
  const maxVal = Math.max(...values, 1);

  return `
        <div class="simple-chart">
            ${items
              .slice(0, 10)
              .map((item, i) => {
                const label =
                  item.type ||
                  item.name ||
                  item.label ||
                  Object.values(item)[0];
                const val = values[i];
                const pct = (val / maxVal) * 100;
                return `
                    <div class="chart-row">
                        <span class="chart-label">${label}</span>
                        <div class="chart-bar-container">
                            <div class="chart-bar" style="width: ${pct}%;"></div>
                            <span class="chart-value">${formatValue(val)}</span>
                        </div>
                    </div>
                `;
              })
              .join("")}
        </div>
        <style>
            .simple-chart { }
            .chart-row { display: flex; align-items: center; margin-bottom: 12px; }
            .chart-label { width: 120px; font-size: 0.85rem; color: rgba(255,255,255,0.7); flex-shrink: 0; }
            .chart-bar-container { flex: 1; display: flex; align-items: center; gap: 12px; }
            .chart-bar { height: 24px; background: linear-gradient(90deg, #667eea, #764ba2); border-radius: 4px; min-width: 4px; }
            .chart-value { font-size: 0.85rem; color: rgba(255,255,255,0.9); font-weight: 600; }
        </style>
    `;
}

/**
 * Render suggestions
 */
function renderSuggestions(suggestions) {
  const stepsDiv = document.getElementById("metadataSuggestedSteps");
  const stepsContent = document.getElementById("suggestedStepsContent");

  if (!suggestions?.length || !stepsDiv || !stepsContent) {
    if (stepsDiv) stepsDiv.classList.add("d-none");
    return;
  }

  stepsDiv.classList.remove("d-none");
  stepsContent.innerHTML = suggestions
    .map(
      (s) => `
        <div class="suggestion-chip" onclick="quickQuery('${s.intent || s.label || s}')">
            ${s.label || s}
        </div>
    `,
    )
    .join("");
}

/**
 * Update metadata badges
 */
function updateMetadataBadges(data, duration) {
  const levelBadge = document.getElementById("routingLevel");
  const timeBadge = document.getElementById("responseTime");
  const sourceBadge = document.getElementById("dataSource");

  if (!levelBadge || !timeBadge || !sourceBadge) return;

  const intent = data.intent || {};
  const tier = intent.tier || 0;
  const tierLabels = { 1: "Command", 2: "Pattern", 3: "Semantic", 4: "ReAct" };

  levelBadge.textContent = `Tier ${tier}: ${tierLabels[tier] || "Unknown"}`;
  timeBadge.textContent = `${duration}ms`;
  sourceBadge.textContent = intent.id || data.executionMode || "-";
}

/**
 * Format markdown text
 */
function formatMarkdown(text) {
  if (!text) return "";

  // Split into lines for processing
  const lines = text.split('\n');
  const processedLines = [];
  let inList = false;
  let listType = null;

  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];

    // Headers
    if (line.startsWith('### ')) {
      if (inList) { processedLines.push(listType === 'ul' ? '</ul>' : '</ol>'); inList = false; }
      processedLines.push(`<h5 class="md-h3 mt-3 mb-2">${line.slice(4)}</h5>`);
      continue;
    }
    if (line.startsWith('## ')) {
      if (inList) { processedLines.push(listType === 'ul' ? '</ul>' : '</ol>'); inList = false; }
      processedLines.push(`<h4 class="md-h2 mt-4 mb-2 text-primary">${line.slice(3)}</h4>`);
      continue;
    }
    if (line.startsWith('# ')) {
      if (inList) { processedLines.push(listType === 'ul' ? '</ul>' : '</ol>'); inList = false; }
      processedLines.push(`<h3 class="md-h1 mt-4 mb-3 fw-bold">${line.slice(2)}</h3>`);
      continue;
    }

    // Unordered list items (-, *, •)
    const ulMatch = line.match(/^(\s*)([-*•])\s+(.+)$/);
    if (ulMatch) {
      if (!inList || listType !== 'ul') {
        if (inList) processedLines.push(listType === 'ul' ? '</ul>' : '</ol>');
        processedLines.push('<ul class="md-list">');
        inList = true;
        listType = 'ul';
      }
      processedLines.push(`<li>${formatInlineMarkdown(ulMatch[3])}</li>`);
      continue;
    }

    // Ordered list items (1., 2., etc.)
    const olMatch = line.match(/^(\s*)(\d+)\.\s+(.+)$/);
    if (olMatch) {
      if (!inList || listType !== 'ol') {
        if (inList) processedLines.push(listType === 'ul' ? '</ul>' : '</ol>');
        processedLines.push('<ol class="md-list">');
        inList = true;
        listType = 'ol';
      }
      processedLines.push(`<li>${formatInlineMarkdown(olMatch[3])}</li>`);
      continue;
    }

    // Close list if we hit a non-list line
    if (inList && line.trim() !== '') {
      processedLines.push(listType === 'ul' ? '</ul>' : '</ol>');
      inList = false;
    }

    // Empty lines become paragraph breaks
    if (line.trim() === '') {
      if (!inList) processedLines.push('<br>');
      continue;
    }

    // Regular paragraph
    processedLines.push(`<p class="md-para">${formatInlineMarkdown(line)}</p>`);
  }

  // Close any open list
  if (inList) {
    processedLines.push(listType === 'ul' ? '</ul>' : '</ol>');
  }

  return processedLines.join('\n');
}

/**
 * Format inline markdown elements (bold, italic, code, links)
 */
function formatInlineMarkdown(text) {
  if (!text) return "";
  return text
    .replace(/\*\*(.*?)\*\*/g, "<strong>$1</strong>")
    .replace(/\*(.*?)\*/g, "<em>$1</em>")
    .replace(
      /`(.*?)`/g,
      '<code class="md-code">$1</code>',
    )
    .replace(/•/g, "&bull;");
}

/**
 * Show error message
 */
function showMetadataError(error) {
  const container = document.getElementById("metadataResponseContainer");
  const contentDiv = document.getElementById("metadataResponseContent");

  if (container && contentDiv) {
    container.classList.add("show");
    contentDiv.innerHTML = `
            <div style="background: rgba(255,82,82,0.2); border-left: 3px solid #ff5252; padding: 16px; border-radius: 0 8px 8px 0;">
                <i class="bi bi-exclamation-triangle"></i> ${error}
            </div>
        `;
  }
}

/**
 * Clear results
 */
function clearMetadataAnalytics() {
  const input = document.getElementById("metadataQuery");
  const container = document.getElementById("metadataResponseContainer");

  if (input) input.value = "";
  if (container) container.classList.remove("show");
}

/**
 * Smart Render - Intelligently render data based on its shape
 */
function smartRender(data) {
  if (!data) return '<p style="color: rgba(255,255,255,0.6);">No data</p>';

  // If it's a string (like an answer), render as markdown
  if (typeof data === "string") {
    return `<div class="markdown-content">${formatMarkdown(data)}</div>`;
  }

  // If it has an 'answer' field, show that prominently
  if (data.answer) {
    return `<div class="answer-block" style="background: rgba(102,126,234,0.1); border-left: 3px solid #667eea; padding: 16px; border-radius: 0 8px 8px 0; margin-bottom: 16px;">
            <div class="markdown-content">${formatMarkdown(data.answer)}</div>
        </div>`;
  }

  // If it has a 'hypothesis' field with 'analysis' (what-if impact analysis), render formatted
  if (data.hypothesis && (data.analysis || data.totalReferences !== undefined)) {
    let html = '';

    // Header with query and total references
    html += `<div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; flex-wrap: wrap; gap: 16px;">
      <div style="background: rgba(102,126,234,0.1); padding: 10px 16px; border-radius: 8px; border-left: 3px solid #667eea;">
        <div style="color: rgba(255,255,255,0.6); font-size: 0.75rem; margin-bottom: 2px;">Query</div>
        <div style="color: white; font-weight: 500;">${data.hypothesis}</div>
      </div>
      ${data.totalReferences !== undefined ? `
        <div style="background: rgba(102,126,234,0.15); padding: 12px 20px; border-radius: 10px; text-align: center;">
          <div style="font-size: 1.75rem; font-weight: 700; color: #667eea;">${data.totalReferences}</div>
          <div style="color: rgba(255,255,255,0.6); font-size: 0.8rem;">Total References</div>
        </div>
      ` : ''}
    </div>`;

    // Render analysis - handle both structured schema and raw text
    if (data.analysis) {
      if (typeof data.analysis === 'string') {
        // Raw markdown text
        html += `<div class="markdown-content" style="background: rgba(255,255,255,0.03); padding: 20px; border-radius: 12px; max-height: 600px; overflow-y: auto;">
          ${formatMarkdown(data.analysis)}
        </div>`;
      } else if (data.analysis.insights && Array.isArray(data.analysis.insights)) {
        // Structured ClaudeInsightSchema format
        const severityColors = {
          critical: '#ff5252',
          high: '#ff9800',
          medium: '#ffc107',
          low: '#4caf50',
          info: '#2196f3'
        };

        // Summary first
        if (data.analysis.summary) {
          html += `<div style="background: rgba(102,126,234,0.1); padding: 16px; border-radius: 10px; margin-bottom: 16px; border-left: 3px solid #667eea;">
            <div style="color: white; line-height: 1.6;">${formatMarkdown(data.analysis.summary)}</div>
          </div>`;
        }

        // Insights as cards
        html += `<div style="display: flex; flex-direction: column; gap: 12px;">`;
        data.analysis.insights.forEach(insight => {
          const color = severityColors[insight.severity] || severityColors.info;
          html += `<div style="background: rgba(255,255,255,0.03); padding: 16px; border-radius: 10px; border-left: 4px solid ${color};">
            <div style="display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 8px;">
              <div style="font-weight: 600; color: white;">${insight.title}</div>
              <span style="background: ${color}; color: ${insight.severity === 'medium' || insight.severity === 'low' ? '#000' : '#fff'}; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 600; text-transform: uppercase;">${insight.severity}</span>
            </div>
            <div style="color: rgba(255,255,255,0.8); line-height: 1.5; margin-bottom: 8px;">${insight.description}</div>
            ${insight.recommendation ? `<div style="color: #69f0ae; font-size: 0.9rem;"><i class="bi bi-lightbulb"></i> ${insight.recommendation}</div>` : ''}
          </div>`;
        });
        html += `</div>`;
      } else {
        // Unknown object format - try to render as markdown
        const analysisText = data.analysis.text || data.analysis.content || data.analysis.response || JSON.stringify(data.analysis, null, 2);
        html += `<div class="markdown-content" style="background: rgba(255,255,255,0.03); padding: 20px; border-radius: 12px; max-height: 600px; overflow-y: auto;">
          ${formatMarkdown(analysisText)}
        </div>`;
      }
    }

    // Render remediation plan if present
    if (data.remediationPlan) {
      html += `<div style="margin-top: 20px;">
        <h5 style="color: #69f0ae; margin-bottom: 12px;"><i class="bi bi-list-check"></i> Remediation Plan</h5>`;

      if (typeof data.remediationPlan === 'string') {
        html += `<div class="markdown-content" style="background: rgba(105,240,174,0.05); padding: 16px; border-radius: 10px; border-left: 3px solid #69f0ae;">
          ${formatMarkdown(data.remediationPlan)}
        </div>`;
      } else if (data.remediationPlan.recommendations && Array.isArray(data.remediationPlan.recommendations)) {
        // Structured ClaudeRecommendationSchema format
        html += `<div style="display: flex; flex-direction: column; gap: 10px;">`;
        data.remediationPlan.recommendations.forEach((rec, idx) => {
          const priorityColors = { critical: '#ff5252', high: '#ff9800', medium: '#ffc107', low: '#4caf50' };
          const color = priorityColors[rec.priority] || '#667eea';
          html += `<div style="background: rgba(105,240,174,0.05); padding: 14px; border-radius: 8px; border-left: 3px solid ${color};">
            <div style="display: flex; align-items: center; gap: 10px; margin-bottom: 6px;">
              <span style="background: ${color}; color: #fff; width: 24px; height: 24px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 0.8rem; font-weight: 700;">${idx + 1}</span>
              <span style="font-weight: 600; color: white;">${rec.title}</span>
            </div>
            <div style="color: rgba(255,255,255,0.8); font-size: 0.9rem; margin-left: 34px;">${rec.description}</div>
            ${rec.steps && rec.steps.length > 0 ? `<ul style="margin: 8px 0 0 34px; padding-left: 16px; color: rgba(255,255,255,0.7); font-size: 0.85rem;">${rec.steps.map(s => `<li>${s}</li>`).join('')}</ul>` : ''}
          </div>`;
        });
        html += `</div>`;
      }
      html += `</div>`;
    }

    return html;
  }

  // If it has 'commands' array (like /help), render as command list
  if (data.commands && Array.isArray(data.commands)) {
    return renderCommandList(data.commands);
  }

  // If it's an array, render as a list/table
  if (Array.isArray(data)) {
    return renderArray(data);
  }

  // PRIORITY: If it has graph data, render inline graph FIRST
  // Graph recipes may also have riskScore/metrics but graph is primary
  if (data.graph && data.graph.nodes) {
    let html = createGraphSection(data.graph, "Graph View", "");

    // Also render score card if present (below graph)
    if (data.riskScore !== undefined) {
      html += renderScoreCard({ riskScore: data.riskScore });
    }

    // Add summary counts if present
    if (data.hotspotCount !== undefined || data.connectorCount !== undefined) {
      const summaryData = {};
      if (data.hotspotCount !== undefined)
        summaryData["Hotspot Fields"] = data.hotspotCount;
      if (data.connectorCount !== undefined)
        summaryData["Shared Connectors"] = data.connectorCount;
      html += `<div style="display: flex; gap: 16px; margin-top: 16px; justify-content: center;">
                ${Object.entries(summaryData)
                  .map(
                    ([label, value]) => `
                    <div style="background: rgba(255,255,255,0.05); padding: 12px 20px; border-radius: 8px; text-align: center;">
                        <div style="font-size: 1.5rem; font-weight: 600; color: #667eea;">${value}</div>
                        <div style="color: rgba(255,255,255,0.6); font-size: 0.85rem;">${label}</div>
                    </div>
                `,
                  )
                  .join("")}
            </div>`;
    }

    return html;
  }

  // If it has known analytics fields, render appropriately
  if (data.riskScore !== undefined || data.score !== undefined) {
    return renderScoreCard(data);
  }

  // If it has counts/metrics, render as stat cards
  if (hasMetricFields(data)) {
    return renderMetrics(data);
  }

  // Default: render as formatted key-value pairs
  return renderObject(data);
}

/**
 * Check if object has metric-like fields
 */
function hasMetricFields(obj) {
  const metricKeys = [
    "count",
    "total",
    "workflows",
    "flows",
    "profiles",
    "fields",
    "objects",
  ];
  return Object.keys(obj).some((k) =>
    metricKeys.some((m) => k.toLowerCase().includes(m)),
  );
}

/**
 * Render command list (for /help)
 */
function renderCommandList(commands) {
  // Group by tier
  const byTier = { 1: [], 2: [], 3: [], 4: [] };
  commands.forEach((cmd) => {
    const tier = cmd.tier || "2";
    if (!byTier[tier]) byTier[tier] = [];
    byTier[tier].push(cmd);
  });

  const tierNames = {
    1: "Commands",
    2: "Pattern Queries",
    3: "Semantic",
    4: "AI Reasoning",
  };
  let html = "";

  Object.entries(byTier).forEach(([tier, cmds]) => {
    if (cmds.length === 0) return;
    html += `<div class="command-group" style="margin-bottom: 20px;">
            <h4 style="color: #667eea; margin-bottom: 12px; font-size: 0.9rem;">Tier ${tier}: ${tierNames[tier]} (${cmds.length})</h4>
            <div style="display: grid; gap: 8px;">`;

    cmds.slice(0, 10).forEach((cmd) => {
      const trigger = cmd.triggers?.[0] || cmd.id;
      html += `<div class="command-item" style="background: rgba(255,255,255,0.05); padding: 12px; border-radius: 8px; cursor: pointer;" onclick="quickQuery('${trigger}')">
                <code style="color: #667eea; background: rgba(102,126,234,0.2); padding: 2px 8px; border-radius: 4px;">${trigger}</code>
                <span style="color: rgba(255,255,255,0.7); margin-left: 12px; font-size: 0.9rem;">${cmd.description || ""}</span>
            </div>`;
    });

    if (cmds.length > 10) {
      html += `<div style="color: rgba(255,255,255,0.5); font-size: 0.85rem; padding: 8px;">... and ${cmds.length - 10} more</div>`;
    }
    html += "</div></div>";
  });

  return html || "<p>No commands found</p>";
}

/**
 * Render array as list or table
 */
function renderArray(arr) {
  if (arr.length === 0)
    return '<p style="color: rgba(255,255,255,0.6);">No items</p>';

  // If items are simple strings/numbers
  if (typeof arr[0] !== "object") {
    return `<ul style="list-style: none; padding: 0; margin: 0;">
            ${arr.map((item) => `<li style="padding: 8px 0; border-bottom: 1px solid rgba(255,255,255,0.1);">${item}</li>`).join("")}
        </ul>`;
  }

  // If items are objects, render as cards
  return `<div style="display: grid; gap: 12px;">
        ${arr
          .slice(0, 20)
          .map((item) => renderItemCard(item))
          .join("")}
        ${arr.length > 20 ? `<p style="color: rgba(255,255,255,0.5);">... and ${arr.length - 20} more items</p>` : ""}
    </div>`;
}

/**
 * Render single item as card
 */
function renderItemCard(item) {
  const title =
    item.name || item.label || item.id || item.title || Object.values(item)[0];
  const subtitle = item.description || item.type || item.status || "";

  return `<div style="background: rgba(255,255,255,0.05); padding: 12px 16px; border-radius: 8px;">
        <div style="color: white; font-weight: 500;">${title}</div>
        ${subtitle ? `<div style="color: rgba(255,255,255,0.6); font-size: 0.85rem; margin-top: 4px;">${subtitle}</div>` : ""}
    </div>`;
}

/**
 * Render metrics as stat cards
 */
function renderMetrics(data) {
  const entries = Object.entries(data).filter(
    ([k, v]) => typeof v === "number" || typeof v === "string",
  );

  return `<div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 16px;">
        ${entries
          .map(
            ([key, value]) => `
            <div style="background: rgba(255,255,255,0.05); padding: 16px; border-radius: 12px; text-align: center;">
                <div style="font-size: 1.8rem; font-weight: 700; color: #667eea;">${value}</div>
                <div style="color: rgba(255,255,255,0.6); font-size: 0.85rem; margin-top: 4px;">${formatLabel(key)}</div>
            </div>
        `,
          )
          .join("")}
    </div>`;
}

/**
 * Render object as key-value pairs
 */
function renderObject(obj) {
  const entries = Object.entries(obj).filter(([k]) => !k.startsWith("_"));

  let html = '<div style="display: grid; gap: 12px;">';
  entries.forEach(([key, value]) => {
    html += `<div style="background: rgba(255,255,255,0.03); padding: 12px 16px; border-radius: 8px;">
            <div style="color: rgba(255,255,255,0.5); font-size: 0.8rem; margin-bottom: 4px;">${formatLabel(key)}</div>
            <div style="color: white;">${formatValue(value)}</div>
        </div>`;
  });
  html += "</div>";
  return html;
}

// ============================================================
// INLINE GRAPH RENDERING FOR METADATA ANALYTICS
// ============================================================

let inlineGraphInstance = null;

const graphTypeColors = {
  Field: "#4a90d9",
  FormulaField: "#3498db",
  Flow: "#27ae60",
  ApexClass: "#8e44ad",
  ApexTrigger: "#e74c3c",
  ValidationRule: "#e91e63",
  Report: "#f39c12",
  Layout: "#1abc9c",
  FlexiPage: "#16a085",
  Dashboard: "#9b59b6",
  WorkflowRule: "#c0392b",
  ProcessBuilder: "#2980b9",
  EmailAlert: "#d35400",
  Object: "#4299e1",
  Unknown: "#718096",
};

function renderInlineGraph(graphData, containerId) {
  const container = document.getElementById(containerId);
  if (!container || !graphData?.nodes) return;

  if (inlineGraphInstance) {
    inlineGraphInstance.destroy();
    inlineGraphInstance = null;
  }

  const elements = [
    ...graphData.nodes.map((n) => ({
      data: {
        id: n.id,
        label: n.label || n.id.split("/").pop(),
        type: n.type || "Unknown",
        flags: n.flags || [],
        isCenter: n.isCenter || false,
      },
    })),
    ...graphData.edges.map((e) => ({
      data: {
        id: e.id || `${e.from}->${e.to}`,
        source: e.from,
        target: e.to,
        edgeType: e.type || "REFERENCES",
      },
    })),
  ];

  inlineGraphInstance = cytoscape({
    container,
    elements,
    style: [
      {
        selector: "node",
        style: {
          "background-color": (ele) =>
            graphTypeColors[ele.data("type")] || "#718096",
          label: "data(label)",
          color: "#ffffff",
          "text-valign": "bottom",
          "text-halign": "center",
          "font-size": "10px",
          "text-margin-y": "5px",
          width: (ele) =>
            ele.data("isCenter")
              ? 50
              : ele.data("flags")?.includes("hotspot")
                ? 40
                : 30,
          height: (ele) =>
            ele.data("isCenter")
              ? 50
              : ele.data("flags")?.includes("hotspot")
                ? 40
                : 30,
          "border-width": (ele) => (ele.data("isCenter") ? 4 : 0),
          "border-color": "#ffffff",
        },
      },
      {
        selector: "edge",
        style: {
          width: 1.5,
          "line-color": "#4a5568",
          "target-arrow-color": "#4a5568",
          "target-arrow-shape": "triangle",
          "curve-style": "bezier",
          opacity: 0.7,
        },
      },
    ],
    layout: {
      name: graphData.layout || "cose",
      animate: true,
      animationDuration: 500,
      nodeRepulsion: 8000,
      idealEdgeLength: 100,
    },
  });

  return inlineGraphInstance;
}

// Store last graph data for full-screen view
let lastGraphData = null;

function createGraphSection(graphData, title, description) {
  const nodeCount = graphData?.nodes?.length || 0;
  const edgeCount = graphData?.edges?.length || 0;
  const containerId = "inlineGraph_" + Date.now();

  // Store for full-screen access
  lastGraphData = graphData;

  const html = `
        <div class="graph-section" style="margin: 20px 0; background: rgba(0,0,0,0.2); border-radius: 12px; padding: 16px;">
            <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
                <h4 style="margin: 0; color: #fff;">${title || "Graph"}</h4>
                <div style="display: flex; align-items: center; gap: 12px;">
                    <span style="color: rgba(255,255,255,0.6); font-size: 0.85rem;">${nodeCount} nodes, ${edgeCount} edges</span>
                    <button onclick="openFullScreenGraph()" style="
                        background: linear-gradient(135deg, #667eea, #764ba2);
                        border: none;
                        color: white;
                        padding: 6px 12px;
                        border-radius: 6px;
                        cursor: pointer;
                        font-size: 0.8rem;
                        display: flex;
                        align-items: center;
                        gap: 4px;
                    ">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
                            <path d="M8 3H5a2 2 0 0 0-2 2v3m18 0V5a2 2 0 0 0-2-2h-3m0 18h3a2 2 0 0 0 2-2v-3M3 16v3a2 2 0 0 0 2 2h3"/>
                        </svg>
                        Full Screen
                    </button>
                </div>
            </div>
            ${description ? `<p style="color: rgba(255,255,255,0.7); margin-bottom: 12px; font-size: 0.9rem;">${description}</p>` : ""}
            <div id="${containerId}" style="width: 100%; height: 400px; background: #1a1a2e; border-radius: 8px;"></div>
            <div style="display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px;">
                <span style="background: #4a90d9; color: #fff; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem;">Field</span>
                <span style="background: #27ae60; color: #fff; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem;">Flow</span>
                <span style="background: #8e44ad; color: #fff; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem;">Apex</span>
                <span style="background: #f39c12; color: #fff; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem;">Report</span>
                <span style="background: #e91e63; color: #fff; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem;">Validation</span>
            </div>
        </div>
    `;

  setTimeout(() => renderInlineGraph(graphData, containerId), 100);
  return html;
}

// Full-screen graph modal
function openFullScreenGraph() {
  if (!lastGraphData) return;

  // Create modal overlay
  const modal = document.createElement("div");
  modal.id = "graphFullScreenModal";
  modal.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100vw;
        height: 100vh;
        background: rgba(0,0,0,0.95);
        z-index: 10000;
        display: flex;
        flex-direction: column;
    `;

  const containerId = "fullScreenGraphContainer_" + Date.now();

  modal.innerHTML = `
        <div style="display: flex; justify-content: space-between; align-items: center; padding: 16px 24px; background: rgba(255,255,255,0.05);">
            <div style="display: flex; align-items: center; gap: 16px;">
                <h3 style="margin: 0; color: #fff;">Graph View</h3>
                <span style="color: rgba(255,255,255,0.6);">${lastGraphData.nodes?.length || 0} nodes, ${lastGraphData.edges?.length || 0} edges</span>
            </div>
            <div style="display: flex; gap: 12px;">
                <button onclick="fullScreenGraphFit()" style="background: rgba(255,255,255,0.1); border: 1px solid rgba(255,255,255,0.2); color: white; padding: 8px 16px; border-radius: 6px; cursor: pointer;">Fit to View</button>
                <button onclick="closeFullScreenGraph()" style="background: #e74c3c; border: none; color: white; padding: 8px 16px; border-radius: 6px; cursor: pointer;">Close (Esc)</button>
            </div>
        </div>
        <div id="${containerId}" style="flex: 1; background: #1a1a2e;"></div>
        <div style="display: flex; flex-wrap: wrap; gap: 8px; padding: 12px 24px; background: rgba(0,0,0,0.3);">
            <span style="background: #4a90d9; color: #fff; padding: 4px 12px; border-radius: 4px; font-size: 0.85rem;">Field</span>
            <span style="background: #27ae60; color: #fff; padding: 4px 12px; border-radius: 4px; font-size: 0.85rem;">Flow</span>
            <span style="background: #8e44ad; color: #fff; padding: 4px 12px; border-radius: 4px; font-size: 0.85rem;">ApexClass</span>
            <span style="background: #e74c3c; color: #fff; padding: 4px 12px; border-radius: 4px; font-size: 0.85rem;">ApexTrigger</span>
            <span style="background: #f39c12; color: #fff; padding: 4px 12px; border-radius: 4px; font-size: 0.85rem;">Report</span>
            <span style="background: #e91e63; color: #fff; padding: 4px 12px; border-radius: 4px; font-size: 0.85rem;">ValidationRule</span>
            <span style="background: #c0392b; color: #fff; padding: 4px 12px; border-radius: 4px; font-size: 0.85rem;">WorkflowRule</span>
            <span style="background: #1abc9c; color: #fff; padding: 4px 12px; border-radius: 4px; font-size: 0.85rem;">Layout</span>
            <span style="background: #9b59b6; color: #fff; padding: 4px 12px; border-radius: 4px; font-size: 0.85rem;">Dashboard</span>
        </div>
    `;

  document.body.appendChild(modal);

  // Render graph after DOM is ready
  setTimeout(() => {
    fullScreenGraphInstance = renderFullScreenGraph(lastGraphData, containerId);
  }, 100);

  // Close on Escape key
  const escHandler = (e) => {
    if (e.key === "Escape") closeFullScreenGraph();
  };
  document.addEventListener("keydown", escHandler);
  modal._escHandler = escHandler;
}

let fullScreenGraphInstance = null;

function renderFullScreenGraph(graphData, containerId) {
  const container = document.getElementById(containerId);
  if (!container || !graphData?.nodes) return null;

  const elements = [
    ...graphData.nodes.map((n) => ({
      data: {
        id: n.id,
        label: n.label || n.id.split("/").pop(),
        type: n.type || "Unknown",
        flags: n.flags || [],
        isCenter: n.isCenter || false,
      },
    })),
    ...graphData.edges.map((e) => ({
      data: {
        id: e.id || `${e.from}->${e.to}`,
        source: e.from,
        target: e.to,
        edgeType: e.type || "REFERENCES",
      },
    })),
  ];

  return cytoscape({
    container,
    elements,
    style: [
      {
        selector: "node",
        style: {
          "background-color": (ele) =>
            graphTypeColors[ele.data("type")] || "#718096",
          label: "data(label)",
          color: "#ffffff",
          "text-valign": "bottom",
          "text-halign": "center",
          "font-size": "12px",
          "text-margin-y": "8px",
          width: (ele) =>
            ele.data("isCenter")
              ? 60
              : ele.data("flags")?.includes("hotspot")
                ? 50
                : 40,
          height: (ele) =>
            ele.data("isCenter")
              ? 60
              : ele.data("flags")?.includes("hotspot")
                ? 50
                : 40,
          "border-width": (ele) =>
            ele.data("isCenter")
              ? 5
              : ele.data("flags")?.includes("hotspot")
                ? 3
                : 0,
          "border-color": (ele) =>
            ele.data("isCenter") ? "#ffffff" : "#e74c3c",
        },
      },
      {
        selector: "edge",
        style: {
          width: 2,
          "line-color": "#4a5568",
          "target-arrow-color": "#4a5568",
          "target-arrow-shape": "triangle",
          "curve-style": "bezier",
          opacity: 0.6,
        },
      },
      {
        selector: "node:selected",
        style: {
          "border-width": 4,
          "border-color": "#667eea",
        },
      },
    ],
    layout: {
      name: graphData.layout || "cose",
      animate: true,
      animationDuration: 800,
      nodeRepulsion: 10000,
      idealEdgeLength: 150,
      fit: true,
      padding: 50,
    },
  });
}

function fullScreenGraphFit() {
  if (fullScreenGraphInstance) {
    fullScreenGraphInstance.fit(null, 50);
  }
}

function closeFullScreenGraph() {
  const modal = document.getElementById("graphFullScreenModal");
  if (modal) {
    if (modal._escHandler) {
      document.removeEventListener("keydown", modal._escHandler);
    }
    if (fullScreenGraphInstance) {
      fullScreenGraphInstance.destroy();
      fullScreenGraphInstance = null;
    }
    modal.remove();
  }
}

// ============================================================
// MAKE FUNCTIONS GLOBAL FOR ONCLICK HANDLERS
// ============================================================
window.executeMetadataQuery = executeMetadataQuery;
window.quickQuery = quickQuery;
window.setPersona = setPersona;
window.clearMetadataAnalytics = clearMetadataAnalytics;
window.selectCommand = selectCommand;
window.renderInlineGraph = renderInlineGraph;
window.createGraphSection = createGraphSection;
window.openFullScreenGraph = openFullScreenGraph;
window.closeFullScreenGraph = closeFullScreenGraph;
window.fullScreenGraphFit = fullScreenGraphFit;

console.log("=== ALL FUNCTIONS REGISTERED TO WINDOW ===");
