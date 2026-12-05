/**
 * Metalligence Dashboard
 * Main dashboard functionality
 */

// Initialize on page load
document.addEventListener("DOMContentLoaded", async () => {
  await loadSystemHealth();
  await loadOrgs();
  await loadDashboard();
});

/**
 * Load system health from /health endpoint
 */
async function loadSystemHealth() {
  try {
    const response = await fetch("/health");
    const data = await response.json();

    const healthElement = document.getElementById("systemHealth");
    const indicator = healthElement.querySelector(".status-indicator");
    const text = healthElement.querySelector("small");

    if (data.status === "healthy") {
      indicator.className = "status-indicator";
      text.textContent = "System Healthy";
    } else if (data.status === "degraded") {
      indicator.className = "status-indicator degraded";
      text.textContent = "System Degraded";
    } else {
      indicator.className = "status-indicator down";
      text.textContent = "System Down";
    }
  } catch (error) {
    console.error("Failed to load system health:", error);
    const healthElement = document.getElementById("systemHealth");
    const indicator = healthElement.querySelector(".status-indicator");
    const text = healthElement.querySelector("small");
    indicator.className = "status-indicator down";
    text.textContent = "System Error";
  }
}

/**
 * Load orgs from /api/org/context endpoint - respects URL params and sessionStorage
 */
async function loadOrgs() {
  try {
    const response = await fetch("/api/org/context");
    const data = await response.json();

    const selector = document.getElementById("orgSelector");
    selector.innerHTML = "";

    if (data.success && data.data?.orgId) {
      const allOrgs = (data.data.allOrgs || []).filter(o =>
        typeof o.orgId === 'string' && o.orgId.startsWith('00D')
      );

      // PRIORITY: URL param > sessionStorage > API default
      const urlParams = new URLSearchParams(window.location.search);
      const urlOrgId = urlParams.get('orgId');
      const savedOrgId = sessionStorage.getItem('selectedOrgId');

      let targetOrgId = data.data.orgId;

      if (urlOrgId) {
        const urlOrg = allOrgs.find(o => o.orgId === urlOrgId);
        if (urlOrg) {
          targetOrgId = urlOrgId;
          sessionStorage.setItem('selectedOrgId', urlOrgId);
        }
      } else if (savedOrgId) {
        const savedOrg = allOrgs.find(o => o.orgId === savedOrgId);
        if (savedOrg) {
          targetOrgId = savedOrgId;
        }
      }

      // Build options for all orgs
      allOrgs.forEach(o => {
        const option = document.createElement("option");
        option.value = o.orgId;
        option.textContent = o.name || o.orgId;
        if (o.orgId === targetOrgId) option.selected = true;
        selector.appendChild(option);
      });

      // Store selected org globally
      window.currentOrgId = targetOrgId;
    } else {
      selector.innerHTML = '<option value="">No orgs found</option>';
    }
  } catch (error) {
    console.error("Failed to load orgs:", error);
    const selector = document.getElementById("orgSelector");
    selector.innerHTML = '<option value="">Error loading orgs</option>';
  }
}

/**
 * Load dashboard content - uses selected org from URL/sessionStorage
 */
async function loadDashboard() {
  const dashboardContent = document.getElementById("dashboardContent");

  try {
    // Get current org from OrgRegistry
    const response = await fetch("/api/org/context");
    const data = await response.json();

    if (!data.success || !data.data || !data.data.orgId) {
      throw new Error("Failed to load org context from OrgRegistry");
    }

    const allOrgs = (data.data.allOrgs || []).filter(o =>
      typeof o.orgId === 'string' && o.orgId.startsWith('00D')
    );

    // PRIORITY: URL param > sessionStorage > API default
    const urlParams = new URLSearchParams(window.location.search);
    const urlOrgId = urlParams.get('orgId');
    const savedOrgId = sessionStorage.getItem('selectedOrgId');

    let orgId = data.data.orgId;
    let orgDetails = data.data.orgDetails || {};
    let customerName = orgDetails.customerName || "Unknown Customer";
    let orgName = orgDetails.name || orgId;
    let orgType = orgDetails.type || "Salesforce Org";

    if (urlOrgId) {
      const urlOrg = allOrgs.find(o => o.orgId === urlOrgId);
      if (urlOrg) {
        orgId = urlOrgId;
        orgName = urlOrg.name || urlOrgId;
        customerName = urlOrg.customerName || customerName;
        orgType = urlOrg.type || orgType;
        sessionStorage.setItem('selectedOrgId', urlOrgId);
      }
    } else if (savedOrgId) {
      const savedOrg = allOrgs.find(o => o.orgId === savedOrgId);
      if (savedOrg) {
        orgId = savedOrgId;
        orgName = savedOrg.name || savedOrgId;
        customerName = savedOrg.customerName || customerName;
        orgType = savedOrg.type || orgType;
      }
    }

    dashboardContent.innerHTML = `
        <h2 class="mb-4">System Overview</h2>

        <div class="row g-4">
            <!-- Connected Org Info -->
            <div class="col-md-6">
                <div class="card">
                    <div class="card-body">
                        <h5 class="card-title">
                            <i class="bi bi-building text-primary"></i> Connected Organization
                        </h5>
                        <div class="mt-3">
                            <small class="d-block text-muted">Customer: <strong>${customerName}</strong></small>
                            <small class="d-block text-muted">Org Name: <strong>${orgName}</strong></small>
                            <small class="d-block text-muted">Org ID: <strong>${orgId}</strong></small>
                            <small class="d-block text-muted">Type: <strong>${orgType}</strong></small>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Platform Health -->
            <div class="col-md-6">
                <div class="card">
                    <div class="card-body">
                        <h5 class="card-title">
                            <i class="bi bi-heart-pulse text-success"></i> Platform Health
                        </h5>
                        <p class="text-muted">All services operational</p>
                        <div class="mt-3">
                            <small class="d-block text-muted">Database: <span class="text-success">Connected</span></small>
                            <small class="d-block text-muted">Cache: <span class="text-success">Connected</span></small>
                            <small class="d-block text-muted">Services: <span class="text-success">Active</span></small>
                        </div>
                    </div>
                </div>
            </div>
        </div>

        <div class="row mt-4">
            <!-- Quick Actions -->
            <div class="col-md-6">
                <div class="card">
                    <div class="card-body">
                        <h5 class="card-title">
                            <i class="bi bi-lightning text-primary"></i> Quick Actions
                        </h5>
                        <p class="text-muted mb-3">Get started with Metalligence</p>
                        <div class="d-grid gap-2">
                            <button class="btn btn-primary btn-sm" onclick="switchTab('services')">
                                <i class="bi bi-grid-3x3-gap me-2"></i> Browse Business Services
                            </button>
                            <button class="btn btn-outline-primary btn-sm" onclick="switchTab('analytics')">
                                <i class="bi bi-chat-dots me-2"></i> Ask Natural Language Questions
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <!-- Welcome Info -->
            <div class="col-md-6">
                <div class="alert alert-info">
                    <h6 class="alert-heading">
                        <i class="bi bi-info-circle me-2"></i> Welcome to Metalligence
                    </h6>
                    <p class="mb-0">
                        Select a <strong>Business Service</strong> to analyze your Salesforce org,
                        or use <strong>Metadata Analytics</strong> for natural language queries.
                    </p>
                </div>
            </div>
        </div>
    `;
  } catch (error) {
    console.error("Failed to load dashboard:", error);
    dashboardContent.innerHTML = `
            <div class="alert alert-danger">
                <h6 class="alert-heading">
                    <i class="bi bi-exclamation-triangle me-2"></i> Error Loading Dashboard
                </h6>
                <p class="mb-0">
                    Could not load organization context. Please ensure the organization is properly configured.
                </p>
                <small class="d-block mt-2 text-muted">Error: ${error.message}</small>
            </div>
        `;
  }
}

/**
 * Switch to a different tab
 */
function switchTab(tabId) {
  const tabButton = document.querySelector(`[data-bs-target="#${tabId}"]`);
  if (tabButton) {
    const tab = new bootstrap.Tab(tabButton);
    tab.show();
  }
}

/**
 * Load a business service
 */
function loadService(serviceId) {
  // Update active state
  document.querySelectorAll(".service-item").forEach((item) => {
    item.classList.remove("active");
  });

  // Safely add active class to clicked item
  if (window.event && window.event.currentTarget) {
    window.event.currentTarget.classList.add("active");
  } else if (window.event && window.event.target) {
    window.event.target.closest(".service-item")?.classList.add("active");
  }

  const serviceContent = document.getElementById("serviceContent");

  // Cache-busting version to force reload of updated files
  const cacheBust = "v=" + Date.now();

  if (serviceId === "workflow-rules") {
    serviceContent.innerHTML = `<iframe src="/workflow-dashboard.html?${cacheBust}" class="full-iframe"></iframe>`;
  } else if (serviceId === "permission-sets") {
    serviceContent.innerHTML = `<iframe src="/permission-analysis-ui.html?${cacheBust}" class="full-iframe"></iframe>`;
  } else if (serviceId === "label-mismatches") {
    // Label Mismatches loads workflow-dashboard.html and shows Label Mismatches tab
    serviceContent.innerHTML = `<iframe src="/workflow-dashboard.html?${cacheBust}#labels" class="full-iframe"></iframe>`;
  } else if (serviceId === "technical-debt") {
    // Technical Debt loads workflow-dashboard.html and shows Technical Debt tab
    serviceContent.innerHTML = `<iframe src="/workflow-dashboard.html?${cacheBust}#tech-debt" class="full-iframe"></iframe>`;
  } else if (serviceId === "ai-assistant") {
    serviceContent.innerHTML =
      '<iframe src="/ai-assistant.html" class="full-iframe"></iframe>';
  } else if (serviceId === "mulesoft-discovery") {
    serviceContent.innerHTML =
      '<iframe src="/mulesoft-discovery.html" class="full-iframe"></iframe>';
  } else {
    serviceContent.innerHTML = `
            <div class="empty-state">
                <i class="bi bi-tools" style="font-size: 64px; opacity: 0.3;"></i>
                <h4 class="mt-4">Coming Soon</h4>
                <p>${serviceId.replace("-", " ")} service is under development</p>
            </div>
        `;
  }
}

// Workflow Rules loads by default in the middle panel

// AI Assistant initialization moved to ai-assistant-init.js
