/**
 * Metalligence Capability Hub
 * Using same IIFE pattern as capability-gallery.js (which works)
 * With complete capability mappings and new layout
 */
(function () {
  "use strict";

  // Complete capability definitions with ALL related pages
  const CAPABILITIES = {
    "automation-topology": {
      name: "Automation Topology",
      question: "How do automations interact?",
      description:
        "Flows, triggers, workflows, execution order, validation rules",
      icon: "bi-lightning-charge",
      color: "#f0883e",
      primaryUrl: "/execution-explorer.html",
      pages: [
        {
          name: "Execution Explorer",
          url: "/execution-explorer.html",
          desc: "Save order, phases, conflicts",
        },
        {
          name: "Flow Optimizer",
          url: "/flow-optimizer.html",
          desc: "15+ analysis commands",
        },
        {
          name: "Workflow Dashboard",
          url: "/workflow-dashboard.html",
          desc: "Workflow rule management",
        },
        {
          name: "Apex Analyzer",
          url: "/apex-analyzer.html",
          desc: "Trigger order by object",
        },
      ],
      recipes: [
        "flow-summary",
        "automation-summary",
        "trigger-order",
        "execution-model",
      ],
    },
    "change-impact": {
      name: "Change Analysis",
      question: "If I change this, what breaks?",
      description:
        "Blast radius, dependencies, risk assessment, change history",
      icon: "bi-bullseye",
      color: "#f85149",
      primaryUrl: "/change-impact.html",
      pages: [
        {
          name: "Change Analysis",
          url: "/change-impact.html",
          desc: "4-phase workflow",
        },
        {
          name: "Impact Analysis",
          url: "/impact-analysis.html",
          desc: "Field impact, What-If, Cascade",
        },
        {
          name: "Metadata Changes",
          url: "/metadata-change-dashboard.html",
          desc: "Change timeline & history",
        },
      ],
      recipes: ["blast-radius", "field-impact-graph", "impact-analysis"],
    },
    "risk-fragility": {
      name: "Risk & Technical Debt",
      question: "Where are the risks and what needs cleanup?",
      description:
        "Brittle components, orphaned fields, unused code, governor limits, quick wins",
      icon: "bi-shield-exclamation",
      color: "#da3633",
      primaryUrl: "/tech-debt-analysis.html",
      pages: [
        {
          name: "Tech Debt Analysis",
          url: "/tech-debt-analysis.html",
          desc: "Brittle, Orphaned, Complex, Coupling, Code Quality",
        },
        {
          name: "Tech Debt Dashboard",
          url: "/technical-debt-dashboard.html",
          desc: "5 tabs: Overview, Code, Unused, Complexity, Limits",
        },
        {
          name: "Apex Analyzer - Risks",
          url: "/apex-analyzer.html",
          desc: "Code quality & risks",
        },
      ],
      recipes: [
        "debt-summary",
        "quick-wins",
        "orphaned-analysis",
        "coupling-analysis",
        "field-risk-analysis",
        "health-scan",
      ],
    },
    "data-semantics": {
      name: "Data Semantics & Protection",
      question: "How is data classified and protected?",
      description:
        "Field classification, PII/PHI detection, permissions, security",
      icon: "bi-lock",
      color: "#3fb950",
      primaryUrl: "/permission-analysis-ui.html",
      pages: [
        {
          name: "AccessRefactor Engine",
          url: "/permission-analysis-ui.html",
          desc: "9 tabs: Profiles, Outliers, PSG, Audit",
        },
        {
          name: "Permissions Security Audit",
          url: "/permission-security-audit.html",
          desc: "Findings & Recommendations",
        },
        {
          name: "Label Mismatches",
          url: "/label-mismatch-analyzer.html",
          desc: "Find naming inconsistencies",
        },
      ],
      recipes: ["permissions-exposure", "security-audit", "label-mismatch"],
    },
    "org-documentation": {
      name: "Org Documentation",
      question: "Generate professional documentation for customers",
      description:
        "PDF/Word export, AI summaries, customizable sections, branding options",
      icon: "bi-file-earmark-pdf",
      color: "#6f42c1",
      primaryUrl: "/org-documentation.html",
      pages: [
        {
          name: "Org Documentation",
          url: "/org-documentation.html",
          desc: "PDF/Word export with sections & branding",
        },
      ],
      recipes: ["org-doc-export", "org-doc-preview", "org-doc-sections"],
    },
  };

  // Cross-Org Capabilities (shown when 2+ orgs selected)
  const CROSS_ORG_CAPABILITIES = {
    "xorg-schema": {
      name: "Schema Comparison",
      question: "How do objects and fields differ between orgs?",
      description: "Compare custom objects, fields, and data types across orgs",
      icon: "bi-diagram-3",
      color: "#3b82f6",
      primaryUrl: "/org-comparison.html",
      intentType: "xorg:schema",
      pages: [
        { name: "Schema Diff", url: "/org-comparison.html", desc: "Side-by-side schema comparison" }
      ],
      recipes: ["schema-diff"]
    },
    "xorg-automation": {
      name: "Automation Drift",
      question: "Which automations differ between orgs?",
      description: "Find flows, triggers, and workflows that don't match",
      icon: "bi-lightning-charge",
      color: "#f59e0b",
      primaryUrl: "/org-comparison.html",
      intentType: "xorg:automation",
      pages: [
        { name: "Automation Diff", url: "/org-comparison.html", desc: "Compare automation components" }
      ],
      recipes: ["automation-diff"]
    },
    "xorg-permissions": {
      name: "Permission Gaps",
      question: "How do security settings differ between orgs?",
      description: "Compare profiles, permission sets, and access controls",
      icon: "bi-shield-lock",
      color: "#8b5cf6",
      primaryUrl: "/org-comparison.html",
      intentType: "xorg:permissions",
      pages: [
        { name: "Permission Diff", url: "/org-comparison.html", desc: "Compare security settings" }
      ],
      recipes: ["permission-diff"]
    },
    "xorg-full": {
      name: "Full Comparison",
      question: "Show me everything that differs between orgs",
      description: "Comprehensive comparison: schema, automation, and permissions",
      icon: "bi-arrow-left-right",
      color: "#22c55e",
      primaryUrl: "/org-comparison.html",
      intentType: "xorg:full",
      pages: [
        { name: "Full Diff", url: "/org-comparison.html", desc: "Complete org comparison" }
      ],
      recipes: ["full-diff"]
    }
  };

  // Tools & Adapters
  const ADDITIONAL_PAGES = [
    {
      name: "MuleSoft Discovery",
      url: "/mulesoft-discovery.html",
      desc: "Integration adapter",
      icon: "bi-cloud",
    },
    {
      name: "Admin Agent",
      url: "/admin-panel.html",
      desc: "Platform administration",
      icon: "bi-gear-wide-connected",
    },
  ];

  // State - extended for multi-org support
  const state = {
    selectedCapability: null,
    orgId: null,
    orgName: "Organization",
    customerName: "Customer",
    timeMode: "current",
    allOrgs: [],
    // Multi-org state
    selectedOrgIds: [],           // Array of selected org IDs
    multiOrgMode: 'single',       // 'single' | 'homogeneous' | 'acquisition'
    customerId: null,             // Customer name for cross-org lookups
  };

  // Cache elements
  const elements = {};

  // Initialize
  document.addEventListener("DOMContentLoaded", init);

  function init() {
    console.log("Metalligence Hub initializing...");
    cacheElements();
    wireEventListeners();
    renderGallery();
    loadOrgContext().catch((err) => console.error("Org context failed:", err));
  }

  function cacheElements() {
    elements.mainSurface = document.getElementById("mainSurface");
    elements.crumbOrg = document.getElementById("crumbOrg");
    elements.crumbCustomer = document.getElementById("crumbCustomer");
    elements.crumbCapability = document.getElementById("crumbCapability");
    elements.crumbCapabilityWrap = document.getElementById(
      "crumbCapabilityWrap",
    );
    elements.sepCapability = document.getElementById("sepCapability");
    elements.capabilityMiniList = document.getElementById("capabilityMiniList");

    // Multi-org selector elements
    elements.multiOrgSelector = document.getElementById('multiOrgSelector');
    elements.orgDropdownBtn = document.getElementById('orgDropdownBtn');
    elements.orgDropdownMenu = document.getElementById('orgDropdownMenu');
    elements.selectedOrgsLabel = elements.orgDropdownBtn?.querySelector('.selected-orgs-label');
    elements.orgCountBadge = elements.orgDropdownBtn?.querySelector('.org-count-badge');
    elements.multiOrgModeBadge = document.getElementById('multiOrgModeBadge');
    elements.modeBadgeText = document.getElementById('modeBadgeText');
  }

  function wireEventListeners() {
    // Brand click
    var brand = document.querySelector(".brand");
    if (brand) {
      brand.addEventListener("click", function (e) {
        e.preventDefault();
        backToGallery();
      });
    }

    // Back to gallery button
    var btnBack = document.getElementById("btnBackToGallery");
    if (btnBack) {
      btnBack.addEventListener("click", function () {
        backToGallery();
      });
    }

    // Breadcrumb clicks
    var crumbs = document.querySelectorAll(".breadcrumbs .crumb");
    crumbs.forEach(function (c) {
      c.addEventListener("click", function (e) {
        e.preventDefault();
        backToGallery();
      });
    });

    // Step 1 click
    var step1 = document.getElementById("step1");
    if (step1) {
      step1.addEventListener("click", function () {
        backToGallery();
      });
    }

    // Time mode radios
    var radios = document.querySelectorAll('input[name="timeMode"]');
    radios.forEach(function (radio) {
      radio.addEventListener("change", function (e) {
        state.timeMode = e.target.value;
      });
    });

  }

  // Restore selection from URL params or sessionStorage
  function restoreSelectionFromSession() {
    var urlParams = new URLSearchParams(window.location.search);
    var urlOrgIds = urlParams.get('orgIds');
    var urlMode = urlParams.get('mode');
    var urlSingleOrg = urlParams.get('orgId');

    console.log('restoreSelectionFromSession - URL params:', {
      orgIds: urlOrgIds,
      mode: urlMode,
      singleOrg: urlSingleOrg
    });

    if (urlOrgIds) {
      state.selectedOrgIds = urlOrgIds.split(',').filter(function(id) { return id; });
      state.multiOrgMode = urlMode || 'homogeneous';
      console.log('Restored from URL:', state.selectedOrgIds, state.multiOrgMode);
      return;
    }

    if (urlSingleOrg) {
      state.selectedOrgIds = [urlSingleOrg];
      state.multiOrgMode = 'single';
      console.log('Restored single org from URL:', state.selectedOrgIds);
      return;
    }

    // Fall back to sessionStorage
    var storedOrgIds = sessionStorage.getItem('selectedOrgIds');
    var storedMode = sessionStorage.getItem('multiOrgMode');
    var storedSingleOrg = sessionStorage.getItem('selectedOrgId');

    console.log('Session storage values:', {
      storedOrgIds: storedOrgIds,
      storedMode: storedMode,
      storedSingleOrg: storedSingleOrg
    });

    if (storedOrgIds) {
      try {
        state.selectedOrgIds = JSON.parse(storedOrgIds);
        state.multiOrgMode = storedMode || 'single';
        console.log('Restored from sessionStorage:', state.selectedOrgIds, state.multiOrgMode);
      } catch (e) {
        console.warn('Failed to parse stored org IDs:', e);
      }
    } else if (storedSingleOrg) {
      state.selectedOrgIds = [storedSingleOrg];
      state.multiOrgMode = 'single';
      console.log('Restored single org from sessionStorage:', state.selectedOrgIds);
    }
  }

  function saveSelectionToSession() {
    sessionStorage.setItem('selectedOrgIds', JSON.stringify(state.selectedOrgIds));
    sessionStorage.setItem('multiOrgMode', state.multiOrgMode);
    if (state.selectedOrgIds.length > 0) {
      sessionStorage.setItem('selectedOrgId', state.selectedOrgIds[0]);
    }
  }

  function groupOrgsByCustomer(orgs) {
    var groups = {};
    orgs.forEach(function(org) {
      var customer = org.customerName || 'Unknown Customer';
      if (!groups[customer]) groups[customer] = [];
      groups[customer].push(org);
    });
    return groups;
  }

  function renderMultiOrgSelector() {
    if (!elements.orgDropdownMenu || !state.allOrgs) return;

    var orgsByCustomer = groupOrgsByCustomer(state.allOrgs);
    var customerNames = Object.keys(orgsByCustomer).sort();

    var html = '';

    // Add "Select All (Same Customer)" if multiple orgs from same customer
    var customersWithMultipleOrgs = customerNames.filter(function(c) {
      return orgsByCustomer[c].length > 1;
    });
    if (customersWithMultipleOrgs.length > 0) {
      html += '<li class="select-all-row">' +
              '<label>' +
              '<input type="checkbox" id="selectAllSameCustomer">' +
              '<span>Select All (Same Customer)</span>' +
              '</label></li>';
    }

    // Render orgs grouped by customer
    customerNames.forEach(function(customer) {
      var orgs = orgsByCustomer[customer];

      html += '<li class="customer-group-header">' + escapeHtml(customer) + '</li>';

      orgs.forEach(function(org) {
        var checked = state.selectedOrgIds.indexOf(org.orgId) !== -1 ? 'checked' : '';
        var typeBadgeClass = getOrgTypeBadgeClass(org.type);
        var typeLabel = org.type || 'Org';

        html += '<li>' +
                '<label class="org-checkbox" data-org-id="' + org.orgId + '" data-customer="' + escapeHtml(customer) + '">' +
                '<input type="checkbox" value="' + org.orgId + '" ' + checked + '>' +
                '<span class="org-name">' + escapeHtml(org.name || org.orgId) + '</span>' +
                '<span class="org-type-badge ' + typeBadgeClass + '">' + escapeHtml(typeLabel) + '</span>' +
                '</label></li>';
      });
    });

    elements.orgDropdownMenu.innerHTML = html;
    wireOrgCheckboxListeners();
  }

  function getOrgTypeBadgeClass(type) {
    if (!type) return '';
    var lowerType = type.toLowerCase();
    if (lowerType.indexOf('prod') !== -1) return 'production';
    if (lowerType.indexOf('sandbox') !== -1 || lowerType.indexOf('full') !== -1 ||
        lowerType.indexOf('partial') !== -1 || lowerType.indexOf('dev') !== -1) return 'sandbox';
    return '';
  }

  function wireOrgCheckboxListeners() {
    var checkboxes = elements.orgDropdownMenu.querySelectorAll('.org-checkbox input[type="checkbox"]');
    checkboxes.forEach(function(checkbox) {
      checkbox.addEventListener('change', handleOrgCheckboxChange);
    });

    var selectAllCheckbox = document.getElementById('selectAllSameCustomer');
    if (selectAllCheckbox) {
      selectAllCheckbox.addEventListener('change', handleSelectAllChange);
    }
  }

  function handleOrgCheckboxChange(e) {
    var orgId = e.target.value;
    var isChecked = e.target.checked;

    console.log('Checkbox changed:', orgId, 'checked:', isChecked, 'before:', state.selectedOrgIds.slice());

    if (isChecked) {
      if (state.selectedOrgIds.indexOf(orgId) === -1) {
        state.selectedOrgIds.push(orgId);
      }
    } else {
      state.selectedOrgIds = state.selectedOrgIds.filter(function(id) { return id !== orgId; });
    }

    console.log('After update:', state.selectedOrgIds.slice());

    // Update primary org (first selected)
    if (state.selectedOrgIds.length > 0) {
      state.orgId = state.selectedOrgIds[0];
      var primaryOrg = state.allOrgs.find(function(o) { return o.orgId === state.orgId; });
      if (primaryOrg) {
        state.orgName = primaryOrg.name || state.orgId;
        state.customerName = primaryOrg.customerName || 'Unknown';
      }
    }

    detectMultiOrgMode();
    updateMultiOrgUI();
    saveSelectionToSession();

    // Set primary on server
    if (state.selectedOrgIds.length > 0) {
      fetch('/api/org/set-primary/' + state.selectedOrgIds[0], { method: 'POST' })
        .catch(function(err) { console.warn('Could not set primary:', err); });
    }

    console.log('Final state - Selected orgs: [' + state.selectedOrgIds.join(', ') + '], Mode: ' + state.multiOrgMode);
    console.log('Session storage saved:', sessionStorage.getItem('selectedOrgIds'));
  }

  function handleSelectAllChange(e) {
    var isChecked = e.target.checked;

    if (isChecked && state.selectedOrgIds.length > 0) {
      var firstOrg = state.allOrgs.find(function(o) { return o.orgId === state.selectedOrgIds[0]; });
      if (firstOrg) {
        var customer = firstOrg.customerName || 'Unknown';
        var customerOrgs = state.allOrgs.filter(function(o) { return o.customerName === customer; });
        state.selectedOrgIds = customerOrgs.map(function(o) { return o.orgId; });
      }
    } else if (!isChecked) {
      if (state.selectedOrgIds.length > 0) {
        state.selectedOrgIds = [state.selectedOrgIds[0]];
      }
    }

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

    var selectedOrgs = state.allOrgs.filter(function(o) {
      return state.selectedOrgIds.indexOf(o.orgId) !== -1;
    });
    var customers = [];
    selectedOrgs.forEach(function(o) {
      var c = o.customerName || 'Unknown';
      if (customers.indexOf(c) === -1) customers.push(c);
    });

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
        var org = state.allOrgs.find(function(o) { return o.orgId === state.selectedOrgIds[0]; });
        elements.selectedOrgsLabel.textContent = org ? org.name : state.selectedOrgIds[0];
      } else {
        var selectedOrgs = state.allOrgs.filter(function(o) {
          return state.selectedOrgIds.indexOf(o.orgId) !== -1;
        });
        var names = selectedOrgs.map(function(o) { return o.name || o.orgId; });
        if (names.length <= 2) {
          elements.selectedOrgsLabel.textContent = names.join(', ');
        } else {
          elements.selectedOrgsLabel.textContent = names[0] + ', ' + names[1] + '...';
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
            elements.modeBadgeText.textContent = 'Homogeneous (' + state.customerId + ')';
          } else {
            elements.modeBadgeText.textContent = 'Acquisition Mode';
          }
        }
      } else {
        elements.multiOrgModeBadge.classList.add('d-none');
      }
    }

    // Update header breadcrumbs
    if (elements.crumbOrg) {
      elements.crumbOrg.textContent = state.selectedOrgIds.length > 1
        ? state.selectedOrgIds.length + ' orgs'
        : state.orgName;
    }
    if (elements.crumbCustomer) {
      elements.crumbCustomer.textContent = state.customerName;
    }

    // Re-render gallery to show correct cards for mode
    if (elements.mainSurface && state.allOrgs.length > 0) {
      renderGallery();
    }
  }

  function escapeHtml(text) {
    var div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
  }

  async function loadOrgContext() {
    try {
      var controller = new AbortController();
      var timeoutId = setTimeout(function () {
        controller.abort();
      }, 5000);

      var response = await fetch("/api/org/context", {
        signal: controller.signal,
      });
      clearTimeout(timeoutId);

      var data = await response.json();
      if (data.success && data.data) {
        // Filter to valid Salesforce org IDs
        state.allOrgs = (data.data.allOrgs || []).filter(function(o) {
          return typeof o.orgId === 'string' && o.orgId.startsWith('00D');
        });

        // Restore selection from URL params or sessionStorage
        restoreSelectionFromSession();

        // If no selection was restored, use API's primary org
        if (state.selectedOrgIds.length === 0) {
          state.orgId = data.data.orgId;
          var details = data.data.orgDetails || {};
          state.orgName = details.name || data.data.orgId;
          state.customerName = details.customerName || state.orgName;
          state.selectedOrgIds = [data.data.orgId];
          state.multiOrgMode = 'single';
        } else {
          // Selection was restored - set state from first selected org
          state.orgId = state.selectedOrgIds[0];
          var selectedOrg = state.allOrgs.find(function(o) { return o.orgId === state.orgId; });
          if (selectedOrg) {
            state.orgName = selectedOrg.name || state.orgId;
            state.customerName = selectedOrg.customerName || 'Unknown';
          }
        }

        console.log('📍 Org context loaded. Selected: [' + state.selectedOrgIds.join(', ') + '], Mode: ' + state.multiOrgMode);

        // Render the multi-org selector
        renderMultiOrgSelector();
        detectMultiOrgMode();
        updateMultiOrgUI();

        // Update breadcrumbs
        if (elements.crumbOrg) elements.crumbOrg.textContent = state.orgName;
        if (elements.crumbCustomer) elements.crumbCustomer.textContent = state.customerName;
      }
    } catch (e) {
      console.warn("Org context timeout or error:", e.message);
      state.orgId = "default";
      state.orgName = "Organization";
      state.customerName = "Customer";
      state.selectedOrgIds = [];
      renderMultiOrgSelector();
    }
  }

  function buildUrl(baseUrl) {
    var params = new URLSearchParams();

    // Multi-org vs single-org params
    if (state.selectedOrgIds.length > 1) {
      params.set("orgIds", state.selectedOrgIds.join(','));
      params.set("mode", state.multiOrgMode);
    } else if (state.orgId && state.orgId !== "default") {
      params.set("orgId", state.orgId);
    }

    if (state.timeMode !== "current") {
      params.set("timeMode", state.timeMode);
    }
    var paramStr = params.toString();
    if (!paramStr) return baseUrl;

    if (baseUrl.indexOf("#") !== -1) {
      var parts = baseUrl.split("#");
      return parts[0] + "?" + paramStr + "#" + parts[1];
    }
    return baseUrl + (baseUrl.indexOf("?") !== -1 ? "&" : "?") + paramStr;
  }

  function navigateTo(url) {
    console.log("Navigating to:", url);
    window.location.href = buildUrl(url);
  }

  function navigateToCrossOrg(baseUrl, intentType) {
    var params = new URLSearchParams();

    console.log("navigateToCrossOrg called:", {
      baseUrl: baseUrl,
      intentType: intentType,
      selectedOrgIds: state.selectedOrgIds,
      multiOrgMode: state.multiOrgMode
    });

    // Get orgIds from state or fall back to sessionStorage
    var orgIds = state.selectedOrgIds;
    if (!orgIds || orgIds.length < 2) {
      // Try to recover from sessionStorage
      var storedOrgIds = sessionStorage.getItem('selectedOrgIds');
      if (storedOrgIds) {
        try {
          orgIds = JSON.parse(storedOrgIds);
          console.log("Recovered orgIds from sessionStorage:", orgIds);
        } catch (e) {
          console.warn("Failed to parse stored orgIds:", e);
        }
      }
    }

    // Always include orgIds and mode for cross-org
    if (orgIds && orgIds.length > 1) {
      params.set("orgIds", orgIds.join(','));
      params.set("mode", state.multiOrgMode || 'homogeneous');
    } else {
      console.error("Cannot navigate: need at least 2 orgs, have:", orgIds);
      alert("Please select at least 2 orgs to use cross-org comparison.");
      return;
    }

    // Add intent type
    if (intentType) {
      params.set("intent", intentType);
    }

    var url = baseUrl + '?' + params.toString();
    console.log("Navigating to cross-org:", url);
    window.location.href = url;
  }

  function backToGallery() {
    state.selectedCapability = null;
    if (elements.crumbCapabilityWrap)
      elements.crumbCapabilityWrap.classList.add("hidden");
    if (elements.sepCapability) elements.sepCapability.classList.add("hidden");
    renderGallery();
  }

  function renderGallery() {
    console.log('renderGallery called - state:', {
      multiOrgMode: state.multiOrgMode,
      selectedOrgIds: state.selectedOrgIds.slice(),
      orgId: state.orgId
    });

    // Choose capabilities based on multi-org mode
    var capSource = state.multiOrgMode !== 'single' ? CROSS_ORG_CAPABILITIES : CAPABILITIES;
    var caps = Object.keys(capSource).map(function (key) {
      return Object.assign({ key: key }, capSource[key]);
    });

    console.log('Rendering', caps.length, 'cards from', state.multiOrgMode !== 'single' ? 'CROSS_ORG_CAPABILITIES' : 'CAPABILITIES');

    populateCapabilityList(null);

    // Different header based on mode
    var headerTitle = state.multiOrgMode !== 'single'
      ? "Cross-Org Analysis"
      : "What do you want to analyze?";
    var headerSubtitle = state.multiOrgMode !== 'single'
      ? "Compare " + state.selectedOrgIds.length + " orgs - find drift and differences"
      : "Select a capability to explore your org's metadata";

    var html =
      '<div class="gallery-view">' +
      '<header class="view-header">' +
      "<h1>" + headerTitle + "</h1>" +
      '<p class="text-muted">' + headerSubtitle + '</p>' +
      "</header>" +
      '<div class="capability-grid">';

    caps.forEach(function (c) {
      var isCrossOrg = c.intentType ? true : false;
      var cardClass = isCrossOrg ? 'capability-card cross-org-card' : 'capability-card';
      var buttonClass = isCrossOrg ? 'btn btn-success btn-sm card-action' : 'btn btn-primary btn-sm card-action';
      var buttonText = isCrossOrg ? 'Compare' : 'Explore';

      html +=
        '<article class="' + cardClass + '" data-cap="' +
        c.key +
        '"' + (c.intentType ? ' data-intent="' + c.intentType + '"' : '') + '>' +
        '<div class="card-icon" style="background:' +
        c.color +
        '">' +
        '<i class="bi ' +
        c.icon +
        '"></i>' +
        "</div>" +
        "<h3>" +
        c.name +
        "</h3>" +
        '<p class="card-question">' +
        c.question +
        "</p>" +
        '<p class="card-desc">' +
        c.description +
        "</p>" +
        '<div class="card-footer">' +
        '<span class="page-count">' +
        c.pages.length +
        " page" +
        (c.pages.length > 1 ? "s" : "") +
        "</span>" +
        '<span class="recipe-count">' +
        c.recipes.length +
        " recipes</span>" +
        "</div>" +
        '<button class="' + buttonClass + '">' + buttonText + ' <i class="bi bi-arrow-right"></i></button>' +
        "</article>";
    });

    html +=
      "</div>" +
      '<div class="additional-section mt-5">' +
      '<h4 class="text-muted mb-3">Tools & Adapters</h4>' +
      '<div class="additional-grid">';

    ADDITIONAL_PAGES.forEach(function (p) {
      html +=
        '<a href="' +
        buildUrl(p.url) +
        '" class="additional-item">' +
        '<i class="bi ' +
        p.icon +
        '"></i>' +
        "<span>" +
        p.name +
        "</span>" +
        "<small>" +
        p.desc +
        "</small>" +
        "</a>";
    });

    html += "</div></div></div>";

    elements.mainSurface.innerHTML = html;

    // Wire card clicks
    var cards = elements.mainSurface.querySelectorAll(".capability-card");
    cards.forEach(function (card) {
      card.addEventListener("click", function (e) {
        var capKey = card.getAttribute("data-cap");
        var intentType = card.getAttribute("data-intent");

        console.log('Card clicked:', capKey, 'intentType:', intentType);
        console.log('Current state at click time:', {
          selectedOrgIds: state.selectedOrgIds.slice(),
          multiOrgMode: state.multiOrgMode
        });

        // Check both capability sources
        var cap = CAPABILITIES[capKey] || CROSS_ORG_CAPABILITIES[capKey];
        if (!cap) return;

        if (e.target.closest(".card-action") || intentType) {
          // For cross-org cards or direct action, navigate with intent
          if (intentType) {
            navigateToCrossOrg(cap.primaryUrl, intentType);
          } else {
            navigateTo(cap.primaryUrl);
          }
        } else {
          // Show detail view (single-org only)
          state.selectedCapability = Object.assign({ key: capKey }, cap);
          renderCapabilityDetail();
        }
      });
    });
  }

  function populateCapabilityList(activeCap) {
    if (!elements.capabilityMiniList) return;

    var caps = Object.keys(CAPABILITIES).map(function (key) {
      return Object.assign({ key: key }, CAPABILITIES[key]);
    });

    var html = "";
    caps.forEach(function (c) {
      var isActive = activeCap && c.key === activeCap.key;
      html +=
        '<div class="capability-mini-item' +
        (isActive ? " active" : "") +
        '" data-cap="' +
        c.key +
        '">' +
        '<i class="bi ' +
        c.icon +
        '" style="color:' +
        c.color +
        '"></i>' +
        "<span>" +
        c.name +
        "</span>" +
        "</div>";
    });

    elements.capabilityMiniList.innerHTML = html;

    // Wire mini list clicks
    var items = elements.capabilityMiniList.querySelectorAll(
      ".capability-mini-item",
    );
    items.forEach(function (item) {
      item.addEventListener("click", function () {
        var capKey = item.getAttribute("data-cap");
        var cap = CAPABILITIES[capKey];
        if (cap.pages.length === 1) {
          navigateTo(cap.primaryUrl);
        } else {
          state.selectedCapability = Object.assign({ key: capKey }, cap);
          renderCapabilityDetail();
        }
      });
    });
  }

  function renderCapabilityDetail() {
    var cap = state.selectedCapability;
    populateCapabilityList(cap);

    var html =
      '<div class="capability-detail">' +
      '<button class="btn btn-outline-secondary mb-4" id="btnBackDetail">' +
      '<i class="bi bi-arrow-left"></i> Back to Gallery' +
      "</button>" +
      '<header class="detail-header" style="border-left: 4px solid ' +
      cap.color +
      '; padding-left: 16px;">' +
      '<h2><i class="bi ' +
      cap.icon +
      '" style="color:' +
      cap.color +
      '"></i> ' +
      cap.name +
      "</h2>" +
      '<p class="lead">' +
      cap.question +
      "</p>" +
      '<p class="text-muted">' +
      cap.description +
      "</p>" +
      "</header>" +
      '<div class="row mt-4">' +
      '<div class="col-md-8">' +
      "<h4>Related Pages & Tools</h4>" +
      '<div class="page-list">';

    cap.pages.forEach(function (p) {
      var fullUrl = buildUrl(p.url);
      html +=
        '<a href="' +
        fullUrl +
        '" class="page-item">' +
        '<div class="page-item-content">' +
        "<strong>" +
        p.name +
        "</strong>" +
        '<p class="mb-0 text-muted small">' +
        p.desc +
        "</p>" +
        "</div>" +
        '<i class="bi bi-arrow-right"></i>' +
        "</a>";
    });

    html +=
      "</div></div>" +
      '<div class="col-md-4">' +
      "<h4>Available Recipes</h4>" +
      '<div class="recipe-list">';

    cap.recipes.forEach(function (r) {
      html += '<span class="recipe-badge">' + r + "</span>";
    });

    html +=
      "</div>" +
      '<div class="mt-4 p-3 bg-light border rounded">' +
      '<h6><i class="bi bi-lightbulb"></i> Quick Start</h6>' +
      '<p class="small text-muted mb-2">Go to primary view:</p>' +
      '<a href="' +
      buildUrl(cap.primaryUrl) +
      '" class="btn btn-sm btn-primary w-100">' +
      "Open " +
      cap.pages[0].name +
      "</a>" +
      "</div>" +
      "</div></div></div>";

    elements.mainSurface.innerHTML = html;

    // Wire back button
    var btnBack = document.getElementById("btnBackDetail");
    if (btnBack) {
      btnBack.addEventListener("click", function () {
        backToGallery();
      });
    }

    // Update breadcrumb
    if (elements.crumbCapability)
      elements.crumbCapability.textContent = cap.name;
    if (elements.crumbCapabilityWrap)
      elements.crumbCapabilityWrap.classList.remove("hidden");
    if (elements.sepCapability)
      elements.sepCapability.classList.remove("hidden");
  }
})();
