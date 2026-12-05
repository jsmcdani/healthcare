/**
 * Metalligence Global Navigation Header
 * Provides consistent breadcrumb navigation across all pages
 * Auto-injects navigation bar at top of page
 */
(function () {
  "use strict";

  // Page to Capability mappings - Extended for 4-level breadcrumbs
  // Structure: capability > tool > page > context (from URL params)
  const PAGE_MAPPINGS = {
    // Automation Topology
    "/execution-explorer.html": {
      capability: "Automation Topology",
      tool: "Execution Explorer",
      page: "Order of Execution",
      capabilityUrl: "/app.html#automation",
      toolUrl: "/execution-explorer.html",
      contextParam: "objectName", // URL param for 4th level
    },
    "/flow-optimizer.html": {
      capability: "Automation Topology",
      tool: "Flow Optimizer",
      page: "Flow Analysis",
      capabilityUrl: "/app.html#automation",
      toolUrl: "/flow-optimizer.html",
      contextParam: "flowName",
    },
    "/workflow-dashboard.html": {
      capability: "Automation Topology",
      tool: "Workflow Dashboard",
      page: "Overview",
      capabilityUrl: "/app.html#automation",
      toolUrl: "/workflow-dashboard.html",
    },
    "/apex-analyzer.html": {
      capability: "Automation Topology",
      tool: "Apex Analyzer",
      page: "Code Analysis",
      capabilityUrl: "/app.html#automation",
      toolUrl: "/apex-analyzer.html",
      contextParam: "className",
    },

    // Change Analysis
    "/change-impact.html": {
      capability: "Change Analysis",
      tool: "Impact Explorer",
      page: "Blast Radius",
      capabilityUrl: "/app.html#change",
      toolUrl: "/change-impact.html",
      contextParam: "target",
    },
    "/impact-analysis.html": {
      capability: "Change Analysis",
      tool: "Impact Analysis",
      page: "Dependencies",
      capabilityUrl: "/app.html#change",
      toolUrl: "/impact-analysis.html",
    },
    "/metadata-change-dashboard.html": {
      capability: "Change Analysis",
      tool: "Metadata Changes",
      page: "Change History",
      capabilityUrl: "/app.html#change",
      toolUrl: "/metadata-change-dashboard.html",
    },

    // Risk & Technical Debt
    "/tech-debt-analysis.html": {
      capability: "Risk & Fragility",
      tool: "Tech Debt Scanner",
      page: "Analysis",
      capabilityUrl: "/app.html#risk",
      toolUrl: "/tech-debt-analysis.html",
    },
    "/technical-debt-dashboard.html": {
      capability: "Risk & Fragility",
      tool: "Tech Debt Dashboard",
      page: "Overview",
      capabilityUrl: "/app.html#risk",
      toolUrl: "/technical-debt-dashboard.html",
    },

    // Data Semantics & Protection
    "/permission-analysis-ui.html": {
      capability: "Data Semantics",
      tool: "AccessRefactor Engine",
      page: "Permission Analysis",
      capabilityUrl: "/app.html#security",
      toolUrl: "/permission-analysis-ui.html",
    },
    "/permission-security-audit.html": {
      capability: "Data Semantics",
      tool: "Security Audit",
      page: "Audit Results",
      capabilityUrl: "/app.html#security",
      toolUrl: "/permission-security-audit.html",
    },
    "/label-mismatch-analyzer.html": {
      capability: "Data Semantics",
      tool: "Label Analyzer",
      page: "Mismatches",
      capabilityUrl: "/app.html#security",
      toolUrl: "/label-mismatch-analyzer.html",
    },

    // Tools & Adapters
    "/admin-panel.html": {
      capability: "Tools",
      tool: "Admin Panel",
      page: "Settings",
      capabilityUrl: "/app.html#tools",
      toolUrl: "/admin-panel.html",
    },
    "/healthcare-admin.html": {
      capability: "Tools",
      tool: "Healthcare Admin",
      page: "HIPAA Admin",
      capabilityUrl: "/app.html#tools",
      toolUrl: "/healthcare-admin.html",
    },
    "/healthcare-login.html": {
      capability: null,
      tool: null,
      page: "Healthcare Login",
      capabilityUrl: null,
      toolUrl: null,
    },
    "/patient-portal.html": {
      capability: "Healthcare",
      tool: "Patient Portal",
      page: "My Health",
      capabilityUrl: "/healthcare-login.html",
      toolUrl: "/patient-portal.html",
    },
    "/healthcare-assistant.html": {
      capability: "Healthcare",
      tool: "Provider Portal",
      page: "Clinical Assistant",
      capabilityUrl: "/healthcare-login.html",
      toolUrl: "/healthcare-assistant.html",
    },
    "/ai-assistant.html": {
      capability: "Tools",
      tool: "AI Assistant",
      page: "Chat",
      capabilityUrl: "/app.html#tools",
      toolUrl: "/ai-assistant.html",
    },
    "/dev-panel.html": {
      capability: "Tools",
      tool: "Dev Panel",
      page: "Diagnostics",
      capabilityUrl: "/app.html#tools",
      toolUrl: "/dev-panel.html",
    },
    "/mulesoft-discovery.html": {
      capability: "Tools",
      tool: "MuleSoft Discovery",
      page: "APIs",
      capabilityUrl: "/app.html#tools",
      toolUrl: "/mulesoft-discovery.html",
    },
    "/ir-plan-viewer.html": {
      capability: "Tools",
      tool: "IR Plan Viewer",
      page: "Plans",
      capabilityUrl: "/app.html#tools",
      toolUrl: "/ir-plan-viewer.html",
    },

    // Org Documentation
    "/org-documentation.html": {
      capability: "Org Documentation",
      tool: "Doc Generator",
      page: "Generate",
      capabilityUrl: "/app.html#docs",
      toolUrl: "/org-documentation.html",
    },

    // Capability Gallery
    "/capability-gallery.html": {
      capability: null,
      tool: null,
      page: "Capability Gallery",
      capabilityUrl: null,
      toolUrl: null,
    },

    // Legacy UI
    "/index.html": {
      capability: "Legacy",
      tool: "Complete Interface",
      page: "All Features",
      capabilityUrl: null,
      toolUrl: "/index.html",
    },

    // Landing page (no breadcrumb needed beyond Home)
    "/app.html": {
      capability: null,
      tool: null,
      page: "Capability Hub",
      capabilityUrl: null,
      toolUrl: null,
    },
  };

  // Capability colors for visual consistency
  const CAPABILITY_COLORS = {
    "Automation Topology": "#f0883e",
    "Change Analysis": "#f85149",
    "Risk & Fragility": "#da3633",
    "Data Semantics": "#3fb950",
    "Org Documentation": "#6f42c1",
    Tools: "#8b949e",
    Legacy: "#6e7681",
  };

  // Get current page path
  function getCurrentPath() {
    return window.location.pathname;
  }

  // Get page info from mappings
  function getPageInfo() {
    const path = getCurrentPath();
    return (
      PAGE_MAPPINGS[path] || {
        capability: "Unknown",
        tool: null,
        page: path.replace("/", "").replace(".html", ""),
        capabilityUrl: null,
        toolUrl: null,
      }
    );
  }

  // Get context from URL params for 4th level breadcrumb
  function getContextFromUrl(contextParam) {
    if (!contextParam) return null;
    const urlParams = new URLSearchParams(window.location.search);
    return urlParams.get(contextParam);
  }

  // Build breadcrumb HTML - Now supports 4 levels:
  // Home > Capability > Tool > Page/Context
  function buildBreadcrumb() {
    const pageInfo = getPageInfo();
    const path = getCurrentPath();

    // Don't show nav on landing page itself
    if (path === "/app.html" || path === "/") {
      return null;
    }

    let breadcrumbItems = [];

    // Level 1: Home is always first
    breadcrumbItems.push({
      label: "Home",
      url: "/app.html",
      icon: "bi-house-fill",
      isHome: true,
    });

    // Level 2: Capability (e.g., "Automation Topology", "Risk & Fragility")
    if (pageInfo.capability) {
      const capColor = CAPABILITY_COLORS[pageInfo.capability] || "#6e7681";
      breadcrumbItems.push({
        label: pageInfo.capability,
        url: pageInfo.capabilityUrl,
        color: capColor,
        isCapability: true,
      });
    }

    // Level 3: Tool (e.g., "Execution Explorer", "Flow Optimizer")
    if (pageInfo.tool) {
      breadcrumbItems.push({
        label: pageInfo.tool,
        url: pageInfo.toolUrl,
        isTool: true,
      });
    }

    // Level 4: Context from URL params (e.g., "Account", "Lead")
    const contextValue = getContextFromUrl(pageInfo.contextParam);
    if (contextValue) {
      // Tool becomes clickable, context becomes current
      breadcrumbItems.push({
        label: contextValue,
        url: null,
        isCurrent: true,
        isContext: true,
      });
    } else if (pageInfo.page && pageInfo.page !== pageInfo.tool) {
      // No context param, show page as current
      breadcrumbItems.push({
        label: pageInfo.page,
        url: null,
        isCurrent: true,
      });
    } else {
      // Tool is the current level - mark the last item as current
      if (breadcrumbItems.length > 0) {
        breadcrumbItems[breadcrumbItems.length - 1].isCurrent = true;
        breadcrumbItems[breadcrumbItems.length - 1].url = null;
      }
    }

    return breadcrumbItems;
  }

  // Cached org context
  let orgContext = null;

  // Fetch org context for display - respects URL params and sessionStorage
  async function fetchOrgContext() {
    try {
      const response = await fetch("/api/org/context");
      const data = await response.json();
      if (data.success && data.data) {
        const allOrgs = (data.data.allOrgs || []).filter(o =>
          typeof o.orgId === 'string' && o.orgId.startsWith('00D')
        );

        // PRIORITY: URL param > sessionStorage > API default
        const urlParams = new URLSearchParams(window.location.search);
        const urlOrgId = urlParams.get('orgId');
        const savedOrgId = sessionStorage.getItem('selectedOrgId');

        let targetOrgId = data.data.orgId;
        let targetOrgName = null;

        if (urlOrgId) {
          const urlOrg = allOrgs.find(o => o.orgId === urlOrgId);
          if (urlOrg) {
            targetOrgId = urlOrgId;
            targetOrgName = urlOrg.name || urlOrgId;
          }
        } else if (savedOrgId) {
          const savedOrg = allOrgs.find(o => o.orgId === savedOrgId);
          if (savedOrg) {
            targetOrgId = savedOrgId;
            targetOrgName = savedOrg.name || savedOrgId;
          }
        }

        if (!targetOrgName) {
          const details = data.data.orgDetails || {};
          targetOrgName = details.name || details.customerName || targetOrgId;
        }

        orgContext = {
          orgId: targetOrgId,
          orgName: targetOrgName,
        };
      }
    } catch (e) {
      console.warn("Nav header: failed to fetch org context", e);
    }
    return orgContext;
  }

  // Render the navigation header
  async function renderNavHeader() {
    const breadcrumb = buildBreadcrumb();

    // Don't render on landing page
    if (!breadcrumb) {
      return;
    }

    // Fetch org context (non-blocking)
    fetchOrgContext().then(updateOrgDisplay);

    // Create nav container
    const navContainer = document.createElement("div");
    navContainer.id = "metaIntelligenceNav";
    navContainer.className = "mi-nav-header";

    // Build breadcrumb HTML - supports 4 levels
    let breadcrumbHtml = breadcrumb
      .map((item, index) => {
        const separator =
          index > 0
            ? '<span class="mi-nav-sep"><i class="bi bi-chevron-right"></i></span>'
            : "";

        if (item.isHome) {
          return `
                    ${separator}
                    <a href="${item.url}" class="mi-nav-crumb mi-nav-home" title="Back to Capability Hub">
                        <i class="${item.icon}"></i>
                        <span>Home</span>
                    </a>
                `;
        } else if (item.isCapability) {
          const style = item.color ? `style="--cap-color: ${item.color}"` : "";
          if (item.url && !item.isCurrent) {
            return `
                        ${separator}
                        <a href="${item.url}" class="mi-nav-crumb mi-nav-capability" ${style}>
                            ${item.label}
                        </a>
                    `;
          } else {
            return `
                        ${separator}
                        <span class="mi-nav-crumb mi-nav-capability ${item.isCurrent ? 'mi-nav-current' : ''}" ${style}>
                            ${item.label}
                        </span>
                    `;
          }
        } else if (item.isTool) {
          if (item.url && !item.isCurrent) {
            return `
                        ${separator}
                        <a href="${item.url}" class="mi-nav-crumb mi-nav-tool">
                            ${item.label}
                        </a>
                    `;
          } else {
            return `
                        ${separator}
                        <span class="mi-nav-crumb mi-nav-tool ${item.isCurrent ? 'mi-nav-current' : ''}">
                            ${item.label}
                        </span>
                    `;
          }
        } else if (item.isContext) {
          return `
                    ${separator}
                    <span class="mi-nav-crumb mi-nav-context mi-nav-current">
                        ${item.label}
                    </span>
                `;
        } else if (item.isCurrent) {
          return `
                    ${separator}
                    <span class="mi-nav-crumb mi-nav-current">
                        ${item.label}
                    </span>
                `;
        }
        return "";
      })
      .join("");

    // Add org indicator and back button
    const orgIndicator = `
            <span class="mi-nav-org" id="mi-nav-org-display" title="Connected Organization">
                <i class="bi bi-building"></i>
                <span id="mi-nav-org-name">Loading...</span>
            </span>
        `;

    const backButton = `
            <button class="mi-nav-back" onclick="window.history.back()" title="Go Back">
                <i class="bi bi-arrow-left"></i>
                <span>Back</span>
            </button>
        `;

    navContainer.innerHTML = `
            <div class="mi-nav-inner">
                <div class="mi-nav-breadcrumb">
                    ${breadcrumbHtml}
                </div>
                <div class="mi-nav-actions">
                    ${orgIndicator}
                    ${backButton}
                </div>
            </div>
        `;

    // Inject at top of body
    document.body.insertBefore(navContainer, document.body.firstChild);

    // Add body padding to account for fixed nav
    document.body.style.paddingTop = "44px";
  }

  // Update org display after fetch
  function updateOrgDisplay() {
    const orgNameEl = document.getElementById("mi-nav-org-name");
    if (orgNameEl && orgContext) {
      orgNameEl.textContent = orgContext.orgName || "No Org";
    } else if (orgNameEl) {
      orgNameEl.textContent = "No Org";
    }
  }

  // Inject CSS if not already present
  function injectStyles() {
    if (document.getElementById("mi-nav-styles")) {
      return;
    }

    const styleEl = document.createElement("link");
    styleEl.id = "mi-nav-styles";
    styleEl.rel = "stylesheet";
    styleEl.href = "/css/nav-header.css";
    document.head.appendChild(styleEl);

    // Also ensure Bootstrap Icons are loaded
    if (!document.querySelector('link[href*="bootstrap-icons"]')) {
      const iconLink = document.createElement("link");
      iconLink.rel = "stylesheet";
      iconLink.href =
        "https://cdn.jsdelivr.net/npm/bootstrap-icons@1.10.0/font/bootstrap-icons.css";
      document.head.appendChild(iconLink);
    }
  }

  // Initialize on DOM ready
  function init() {
    injectStyles();
    // Small delay to ensure CSS is loaded
    setTimeout(renderNavHeader, 10);
  }

  // Run on DOMContentLoaded or immediately if already loaded
  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }

  // Expose for manual re-render if needed
  window.MetalligenceNav = {
    refresh: renderNavHeader,
    getPageInfo: getPageInfo,
  };
})();
