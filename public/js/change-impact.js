(function () {
  const state = {
    orgId: null,
    orgName: null,
    targets: [],
    typeaheadVisible: false,
    currentContext: null,
    targetSearchAbort: null,
    selectedTarget: null,
    selectedDepth: 2,
    cachedClusters: null,
    cachedRawItems: null,
    // Drill-down state
    targetNodeId: null,  // Current target's node ID for drill-down API
    totalInboundCount: 0,  // Total inbound items (may exceed cached)
    totalOutboundCount: 0,  // Total outbound items (may exceed cached)
    loadedClusterItems: {},  // Tracks which clusters have been fully loaded via API
    activeRefTypes: new Set([
      "READ",
      "WRITE",
      "FILTER",
      "ASSIGN",
      "INVOKE",
      "TRIGGERED_BY",
      "CONSTRAINED_BY",
      "USES",
    ]),
    changeIntent: "all", // all, delete, modify, rename, required, type-change
  };

  // ============================================================================
  // CHANGE INTENT CONFIGURATION
  // ============================================================================

  const CHANGE_INTENT_CONFIG = {
    all: {
      label: "All",
      explanation:
        "Showing all dependencies with full risk analysis across all change types.",
      icon: "bi-grid-3x3-gap",
      cssClass: "",
      breakingRefTypes: [
        "WRITE",
        "FILTER",
        "TRIGGERED_BY",
        "INVOKE",
        "ASSIGN",
        "CONSTRAINED_BY",
      ],
      degradingRefTypes: ["READ", "USES", "REFERENCES"],
    },
    delete: {
      label: "Delete",
      explanation:
        "Analyzing what breaks if this metadata is DELETED. Components with WRITE, FILTER, or TRIGGERED_BY relationships will fail.",
      icon: "bi-trash",
      cssClass: "intent-delete",
      breakingRefTypes: [
        "WRITE",
        "FILTER",
        "TRIGGERED_BY",
        "INVOKE",
        "ASSIGN",
        "CONSTRAINED_BY",
      ],
      degradingRefTypes: ["READ", "USES", "REFERENCES"],
    },
    modify: {
      label: "Modify",
      explanation:
        "Analyzing what breaks if this metadata is MODIFIED. Value-dependent components (FILTER, CONSTRAINED_BY) need review.",
      icon: "bi-pencil",
      cssClass: "intent-modify",
      breakingRefTypes: ["FILTER", "CONSTRAINED_BY"],
      degradingRefTypes: ["READ", "WRITE", "USES"],
    },
    rename: {
      label: "Rename",
      explanation:
        "Analyzing what breaks if this metadata is RENAMED. Hard-coded references in Apex, formulas, and flows will break.",
      icon: "bi-input-cursor-text",
      cssClass: "intent-rename",
      breakingRefTypes: ["WRITE", "READ", "FILTER", "INVOKE", "TRIGGERED_BY"],
      degradingRefTypes: ["USES", "REFERENCES"],
    },
    required: {
      label: "Make Required",
      explanation:
        "Analyzing what breaks if this field becomes REQUIRED. Data loaders, integrations, and flows without this field will fail.",
      icon: "bi-asterisk",
      cssClass: "intent-required",
      breakingRefTypes: ["WRITE"],
      degradingRefTypes: ["TRIGGERED_BY", "INVOKE"],
    },
    "type-change": {
      label: "Change Type",
      explanation:
        "Analyzing what breaks if the DATA TYPE changes. Type-dependent logic in formulas, validation rules, and Apex will fail.",
      icon: "bi-arrow-left-right",
      cssClass: "intent-type-change",
      breakingRefTypes: ["FILTER", "CONSTRAINED_BY", "WRITE", "READ"],
      degradingRefTypes: ["USES", "REFERENCES"],
    },
  };

  // ============================================================================
  // EXECUTION PHASE DETECTION
  // ============================================================================

  const EXECUTION_PHASES = {
    "before-save": {
      label: "Before Save",
      icon: "bi-lightning",
      cssClass: "phase-before-save",
      description: "Executes before record is saved",
    },
    "after-save": {
      label: "After Save",
      icon: "bi-check2-circle",
      cssClass: "phase-after-save",
      description: "Executes after record is committed",
    },
    async: {
      label: "Async",
      icon: "bi-clock-history",
      cssClass: "phase-async",
      description: "Executes asynchronously",
    },
    "ui-time": {
      label: "UI Time",
      icon: "bi-display",
      cssClass: "phase-ui-time",
      description: "Affects UI rendering",
    },
    "report-time": {
      label: "Report Time",
      icon: "bi-file-earmark-bar-graph",
      cssClass: "phase-report-time",
      description: "Evaluated when reports run",
    },
    "deploy-time": {
      label: "Deploy Time",
      icon: "bi-rocket",
      cssClass: "phase-deploy-time",
      description: "Evaluated during deployment",
    },
    unknown: {
      label: "Unknown",
      icon: "bi-question-circle",
      cssClass: "phase-unknown",
      description: "Execution phase not determined",
    },
  };

  // User-friendly display names for metadata types (global)
  const TYPE_DISPLAY_NAMES = {
    FlexiPage: "Lightning Page",
    ApexTrigger: "Apex Trigger",
    ApexClass: "Apex Class",
    ValidationRule: "Validation Rule",
    PermissionSet: "Permission Set",
    FieldSet: "Field Set",
    ListView: "List View",
  };

  const getTypeDisplayName = (type) => TYPE_DISPLAY_NAMES[type] || type;

  /**
   * Detect execution phase based on metadata type and refType
   */
  function detectExecutionPhase(type, refType) {
    // Before Save: Validation rules, before-save triggers, before-save flows
    if (type === "ValidationRule") return "before-save";
    if (type === "ApexTrigger" && refType === "TRIGGERED_BY")
      return "before-save";
    if (type === "Flow" && refType === "TRIGGERED_BY") return "before-save"; // Record-triggered flows default

    // After Save: After-save triggers, process builders, workflow rules
    if (type === "ApexTrigger" && refType !== "TRIGGERED_BY")
      return "after-save";
    if (type === "WorkflowRule") return "after-save";
    if (type === "ProcessBuilder") return "after-save";

    // Async: Scheduled jobs, batch apex, queueable
    if (type === "ApexClass" && (refType === "INVOKE" || refType === "USES"))
      return "async";
    if (type === "ScheduledJob") return "async";

    // UI Time: Layouts, Lightning pages, Visualforce
    if (type === "Layout") return "ui-time";
    if (type === "FlexiPage" || type === "LightningPage") return "ui-time";
    if (type === "VisualforcePage") return "ui-time";
    if (type === "Profile" || type === "PermissionSet") return "ui-time";

    // Report Time: Reports, dashboards, list views
    if (type === "Report") return "report-time";
    if (type === "Dashboard") return "report-time";
    if (type === "ListView") return "report-time";

    // Deploy Time: Apex classes (compilation), custom metadata
    if (type === "ApexClass" && refType === "REFERENCES") return "deploy-time";
    if (type === "CustomMetadata") return "deploy-time";

    // Generic flows - depends on trigger type
    if (type === "Flow") return "after-save";

    return "unknown";
  }

  /**
   * Generate risk reason based on intent and refType
   */
  function generateRiskReason(type, refType, intent) {
    const intentConfig = CHANGE_INTENT_CONFIG[intent];
    if (!intentConfig) return "";

    const isBreaking = intentConfig.breakingRefTypes?.includes(refType);
    const isDegrading = intentConfig.degradingRefTypes?.includes(refType);

    if (intent === "all") {
      // Generic risk reasons for "All" view
      if (refType === "WRITE") return "Writes to this target";
      if (refType === "TRIGGERED_BY") return "Triggers on this target";
      if (refType === "FILTER") return "Uses this for filtering";
      if (refType === "INVOKE") return "Invokes this component";
      if (refType === "READ") return "Reads from this target";
    }

    if (intent === "delete") {
      if (type === "ApexTrigger")
        return "Trigger will fail on missing field/object reference";
      if (type === "Flow")
        return "Flow will error when accessing deleted metadata";
      if (type === "ValidationRule")
        return "Validation rule formula will fail to compile";
      if (type === "Report") return "Report will show error or lose column";
      if (type === "Layout") return "Layout will lose field display";
      if (refType === "WRITE")
        return "Component writes to this - will fail on delete";
      if (refType === "FILTER") return "Uses this for filtering - will break";
    }

    if (intent === "modify") {
      if (type === "ValidationRule")
        return "May fail if value constraints change";
      if (refType === "FILTER") return "Filter logic depends on current values";
      if (refType === "CONSTRAINED_BY")
        return "Validation depends on current field definition";
    }

    if (intent === "rename") {
      if (type === "ApexClass" || type === "ApexTrigger")
        return "Hard-coded API name reference will break";
      if (type === "Flow") return "Flow references API name directly";
      if (type === "Report") return "Report column binding will fail";
    }

    if (intent === "required") {
      if (refType === "WRITE")
        return "Must provide value or insert/update will fail";
      if (type === "Flow") return "Flow must set value before save";
      if (type === "ApexClass") return "Code must populate required field";
    }

    if (intent === "type-change") {
      if (type === "ValidationRule") return "Type comparison logic will fail";
      if (type === "ApexClass") return "Apex variable type mismatch";
      if (refType === "FILTER") return "Filter operator may become invalid";
    }

    if (isBreaking) return "High impact - likely to break";
    if (isDegrading) return "Medium impact - may degrade functionality";

    return "";
  }

  /**
   * Determine if an item will break based on change intent
   */
  function getImpactClassification(type, refType, intent) {
    const intentConfig = CHANGE_INTENT_CONFIG[intent];
    if (!intentConfig) return "neutral";

    if (intentConfig.breakingRefTypes?.includes(refType)) return "will-break";
    if (intentConfig.degradingRefTypes?.includes(refType))
      return "will-degrade";

    return "safe";
  }

  /**
   * Get row CSS class based on current change intent
   */
  function getRowClass(type, refType) {
    const intent = state.changeIntent;
    if (intent === "VIEW_ONLY_DISABLED") return "";
    return getImpactClassification(type, refType, intent);
  }

  // RefType labels and badge styling
  const REF_TYPE_LABELS = {
    READ: { label: "Reads", icon: "bi-eye", color: "primary" },
    WRITE: { label: "Writes", icon: "bi-pencil", color: "warning" },
    FILTER: { label: "Filters", icon: "bi-funnel", color: "info" },
    ASSIGN: {
      label: "Assigns",
      icon: "bi-arrow-right-circle",
      color: "success",
    },
    INVOKE: { label: "Invokes", icon: "bi-play-circle", color: "danger" },
    TRIGGERED_BY: {
      label: "Triggered By",
      icon: "bi-lightning",
      color: "warning",
    },
    CONSTRAINED_BY: {
      label: "Constrained By",
      icon: "bi-lock",
      color: "danger",
    },
    USES: { label: "Uses", icon: "bi-link-45deg", color: "secondary" },
    REFERENCES: { label: "References", icon: "bi-link", color: "secondary" },
    DEPENDS_ON: {
      label: "Depends On",
      icon: "bi-arrow-down-circle",
      color: "info",
    },
    CONTAINS: { label: "Contains", icon: "bi-box", color: "dark" },
    EXTENDS: { label: "Extends", icon: "bi-diagram-2", color: "primary" },
    IMPLEMENTS: {
      label: "Implements",
      icon: "bi-check-circle",
      color: "success",
    },
  };

  function getRefTypeLabel(refType) {
    const config = REF_TYPE_LABELS[refType] || REF_TYPE_LABELS.USES;
    return config.label;
  }

  function getRefTypeBadgeClass(refType, edgeType) {
    const type = refType || edgeType || "USES";
    const config = REF_TYPE_LABELS[type] || REF_TYPE_LABELS.USES;
    return `bg-${config.color}`;
  }

  function formatRefTypes(byRefType) {
    if (!byRefType || Object.keys(byRefType).length === 0) {
      return '<span class="badge bg-secondary">USES</span>';
    }
    return Object.entries(byRefType)
      .map(([type, count]) => {
        const config = REF_TYPE_LABELS[type] || REF_TYPE_LABELS.USES;
        return `<span class="badge bg-${config.color}" title="${config.label}"><i class="bi ${config.icon} me-1"></i>${count}</span>`;
      })
      .join(" ");
  }

  /**
   * Render execution phase badge for a metadata type
   */
  function renderPhaseBadge(type, refType) {
    const phase = detectExecutionPhase(type, refType);
    const phaseConfig = EXECUTION_PHASES[phase] || EXECUTION_PHASES.unknown;
    return `<span class="phase-badge ${phaseConfig.cssClass}" title="${phaseConfig.description}"><i class="bi ${phaseConfig.icon} me-1"></i>${phaseConfig.label}</span>`;
  }

  const elements = {};

  document.addEventListener("DOMContentLoaded", () => {
    cacheElements();
    initSessionObjective();
    wireOrgSelector();
    wireSearch();
    wireActions();
    loadOrgContext();
  });

  // Handle back/forward navigation (bfcache restoration)
  window.addEventListener("pageshow", (event) => {
    if (event.persisted) {
      // Page was restored from bfcache - reinitialize
      console.log("[change-impact] Page restored from cache, reinitializing...");
      loadOrgContext();
    }
  });

  function cacheElements() {
    elements.targetInput = document.getElementById("targetSearchInput");
    elements.typeahead = document.getElementById("targetTypeahead");
    elements.targetPrompt = document.getElementById("targetPrompt");
    elements.resultsState = document.getElementById("resultsState");
    elements.loadingState = document.getElementById("loadingState");
    elements.errorState = document.getElementById("errorState");
    elements.errorMessage = document.getElementById("errorMessage");
    elements.summaryCards = {
      blastRadius: document.getElementById("blastRadiusScore"),
      totalImpacted: document.getElementById("totalImpactedCount"),
      highRisk: document.getElementById("highRiskCount"),
      recommendations: document.getElementById("recommendationsCount"),
    };
    elements.impactTableBody = document.getElementById("impactTableBody");
    elements.impactItemsSummary = document.getElementById("impactItemsSummary");
    elements.summaryKeyPoints = document.getElementById("summaryKeyPoints");
    elements.recommendationsList = document.getElementById(
      "recommendationsList",
    );
    elements.contextTargetLabel = document.getElementById("contextTargetLabel");
    elements.contextScopeLabel = document.getElementById("contextScopeLabel");
    elements.workflowSteps = document.querySelectorAll(
      ".session-objective-step",
    );
    elements.crumbTarget = document.getElementById("crumbTarget");
    elements.sessionBanner = document.getElementById("sessionBanner");
    elements.orgSelector = document.getElementById("orgSelector");
    elements.riskFragilityLink = document.getElementById("riskFragilityLink");
    elements.executionExplorerLink = document.getElementById(
      "executionExplorerLink",
    );
  }

  function initSessionObjective() {
    if (!window.SessionObjective) return;

    SessionObjective.init("change-impact", {
      name: "Change Analysis",
      question: "If I change or remove this metadata, what else is affected?",
      icon: "bi-diagram-3",
    });

    SessionObjective.subscribe(updateSessionUI);
  }

  function updateSessionUI(sessionState) {
    if (!sessionState) return;

    if (sessionState.target && elements.crumbTarget) {
      elements.crumbTarget.textContent =
        sessionState.target.displayLabel || sessionState.target.targetName;
    } else if (elements.crumbTarget) {
      elements.crumbTarget.textContent = "Target";
    }

    const capabilityLinkSuffix = sessionState.target?.targetName
      ? `?target=${encodeURIComponent(sessionState.target.targetName)}`
      : "";

    if (elements.riskFragilityLink) {
      elements.riskFragilityLink.href = `/technical-debt-dashboard.html${capabilityLinkSuffix}`;
    }
    if (elements.executionExplorerLink) {
      elements.executionExplorerLink.href = `/execution-explorer.html${capabilityLinkSuffix}`;
    }

    renderWorkflowSteps(
      sessionState.target ? "review-results" : "select-target",
    );
  }

  function wireOrgSelector() {
    if (!elements.orgSelector) return;
    elements.orgSelector.addEventListener("change", (event) => {
      state.orgId = event.target.value;
    });
  }

  async function loadOrgContext() {
    try {
      const response = await fetch("/api/org/context");
      const payload = await response.json();
      if (payload.success && payload.data?.orgId) {
        // Get all valid orgs
        const allOrgs = (payload.data.allOrgs || []).filter(o =>
          typeof o.orgId === 'string' && o.orgId.startsWith('00D')
        );

        // PRIORITY: URL param > sessionStorage > API default
        const urlParams = new URLSearchParams(window.location.search);
        const urlOrgId = urlParams.get('orgId');
        const savedOrgId = sessionStorage.getItem('selectedOrgId');

        let targetOrgId = null;
        let targetOrgName = null;

        // Check URL param first
        if (urlOrgId) {
          const urlOrg = allOrgs.find(o => o.orgId === urlOrgId);
          if (urlOrg) {
            targetOrgId = urlOrgId;
            targetOrgName = urlOrg.name || urlOrgId;
            sessionStorage.setItem('selectedOrgId', urlOrgId);
            console.log('📍 Change Impact: Using org from URL:', urlOrgId);
          }
        }

        // Check sessionStorage
        if (!targetOrgId && savedOrgId) {
          const savedOrg = allOrgs.find(o => o.orgId === savedOrgId);
          if (savedOrg) {
            targetOrgId = savedOrgId;
            targetOrgName = savedOrg.name || savedOrgId;
            console.log('📍 Change Impact: Using org from sessionStorage:', savedOrgId);
          }
        }

        // Fall back to API default
        if (!targetOrgId) {
          targetOrgId = payload.data.orgId;
          const details = payload.data.orgDetails || {};
          targetOrgName = details.name || details.customerName || payload.data.orgName || payload.data.orgId;
        }

        state.orgId = targetOrgId;
        state.orgName = targetOrgName;

        if (elements.orgSelector) {
          // Build selector with all orgs
          const options = allOrgs.map(o => {
            const selected = o.orgId === state.orgId ? ' selected' : '';
            const label = o.name || o.orgId;
            return `<option value="${o.orgId}"${selected}>${label}</option>`;
          }).join('');
          elements.orgSelector.innerHTML = options;
        }
      } else {
        showError("Unable to determine org context.");
      }
    } catch (error) {
      console.error("Failed to load org context", error);
      showError("Unable to load organization context.");
    }
  }

  function wireSearch() {
    if (!elements.targetInput) return;
    let debounceTimer;

    elements.targetInput.addEventListener("input", (event) => {
      const term = event.target.value.trim();
      hideTypeahead();

      if (term.length < 2) {
        return;
      }

      clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => fetchTargets(term), 250);
    });

    document.addEventListener("click", (event) => {
      if (!event.target.closest(".target-search-container")) {
        hideTypeahead();
      }
    });
  }

  function renderWorkflowSteps(activeStep) {
    const stepOrder = [
      "select-capability",
      "select-target",
      "review-results",
      "take-action",
    ];
    const activeIndex = stepOrder.indexOf(activeStep);

    elements.workflowSteps.forEach((step) => {
      const stepId = step.getAttribute("data-step");
      const stepIndex = stepOrder.indexOf(stepId);

      step.classList.remove("completed", "active");

      if (stepId === activeStep) {
        step.classList.add("active");
      } else if (stepIndex < activeIndex && stepIndex >= 0) {
        // All previous steps are completed
        step.classList.add("completed");
      }
    });
  }

  function showTypeahead(items = []) {
    if (!elements.typeahead) return;
    if (!items.length) {
      hideTypeahead();
      return;
    }

    elements.typeahead.innerHTML = items
      .map(
        (item) => `
        <div class="typeahead-item" data-id="${item.targetId}">
            <div>
                <div class="fw-semibold">${item.displayLabel || item.targetName}</div>
                <div class="meta">${item.targetType || "metadata"} • ${item.objectName || "Unknown object"}</div>
            </div>
            <span class="badge bg-light text-dark">${item.metadataType || "metadata"}</span>
        </div>
    `,
      )
      .join("");

    elements.typeahead.classList.remove("d-none");
    state.typeaheadVisible = true;

    elements.typeahead.querySelectorAll(".typeahead-item").forEach((node) => {
      node.addEventListener("click", () => {
        const target = state.targets.find(
          (t) => t.targetId === node.dataset.id,
        );
        if (target) {
          selectTarget(target);
        }
        hideTypeahead();
      });
    });
  }

  function hideTypeahead() {
    if (elements.typeahead) {
      elements.typeahead.classList.add("d-none");
      elements.typeahead.innerHTML = "";
    }
    state.typeaheadVisible = false;
  }

  async function fetchTargets(query) {
    if (!state.orgId) {
      showError("Please select an organization first.");
      return;
    }

    try {
      const params = new URLSearchParams({ query, orgId: state.orgId });
      const response = await fetch(
        `/api/capabilities/change-impact/targets?${params.toString()}`,
      );
      const payload = await response.json();
      if (payload.success) {
        state.targets = payload.targets || [];
        showTypeahead(state.targets);
      } else {
        showError(payload.error || "Failed to search metadata targets.");
      }
    } catch (error) {
      console.error("Target search failed", error);
      showError("Unable to search metadata targets.");
    }
  }

  function selectTarget(target) {
    if (window.SessionObjective) {
      SessionObjective.setTarget(target);
    }
    elements.targetInput.value = target.displayLabel || target.targetName;

    // Store selected target
    state.selectedTarget = target;

    // Enable the Analyze button
    const analyzeBtn = document.getElementById("runAnalysisBtn");
    if (analyzeBtn) {
      analyzeBtn.disabled = false;
    }

    // Get selected depth from UI
    const depthRadio = document.querySelector(
      'input[name="depthOption"]:checked',
    );
    const depth = depthRadio ? parseInt(depthRadio.value, 10) : 2;
    state.selectedDepth = depth;

    // Show results panel immediately
    showResultsPanel(target);

    // Fetch graph data (cache-first - fast visualization ~100ms)
    // DO NOT auto-run runImpactAnalysis - user must click "Analyze" button for slow LLM recipe
    fetchAndRenderObjectGraph(target, depth);
  }

  function showResultsPanel(target) {
    // Show results panel immediately with loading state
    elements.resultsState?.classList.remove("d-none");
    elements.targetPrompt?.classList.add("d-none");
    elements.errorState?.classList.add("d-none");

    // Update context strip
    if (elements.contextTargetLabel) {
      elements.contextTargetLabel.textContent =
        target.displayLabel || target.targetName || "-";
    }

    // Show loading indicators in summary cards
    elements.summaryCards.blastRadius.textContent = "...";
    elements.summaryCards.totalImpacted.textContent = "...";
    elements.summaryCards.highRisk.textContent = "...";
    elements.summaryCards.recommendations.textContent = "...";

    // Show loading state for recommendations
    const recList = document.getElementById("recommendationsList");
    if (recList) {
      recList.innerHTML =
        '<li class="text-muted"><i class="bi bi-hourglass-split me-2"></i>Generating AI recommendations...</li>';
    }

    const summaryPoints = document.getElementById("summaryKeyPoints");
    if (summaryPoints) {
      summaryPoints.innerHTML =
        '<div class="text-muted"><i class="bi bi-hourglass-split me-2"></i>Analyzing dependencies...</div>';
    }

    renderWorkflowSteps("review-results");
  }

  async function runImpactAnalysis(target, depth = 2) {
    if (!state.orgId) {
      showError("Please select an organization first.");
      return;
    }

    showLoading();
    state.selectedTarget = target;
    state.selectedDepth = depth;

    const sessionState = window.SessionObjective?.getState();

    // Determine collection type first
    const collection = target.details?.collection ||
      target.targetCollection ||
      (target.metadataType === 'field' ? 'fields' : 'objects');

    // For fields, ALWAYS use Object.FieldName format (dot separator)
    // This is the format ArangoDB uses for field document keys
    let computedNodeId;
    if (collection === 'fields' && target.objectName && target.targetName) {
      // Build correct key: Object.FieldName with DOT
      const fieldKey = `${target.objectName}.${target.targetName}`;
      computedNodeId = `org_${state.orgId}_fields/${fieldKey}`;
    } else {
      // For non-fields, use existing logic
      const computedNodeKey = target.nodeKey || target.details?.id || target.targetId || target.targetName;
      computedNodeId = target.nodeId ||
        target.details?._id ||
        target.targetNodeId ||
        `org_${state.orgId}_${collection || 'objects'}/${computedNodeKey}`;
    }

    // Store target node ID for drill-down API calls
    state.targetNodeId = computedNodeId;
    state.loadedClusterItems = {};  // Reset loaded items cache

    // Extract node key from computed node ID
    const nodeKey = computedNodeId.split('/').pop();

    const body = {
      orgId: state.orgId,
      targetId: target.targetId,
      targetType: target.targetType,
      targetName: target.targetName,
      displayLabel: target.displayLabel,
      objectName: target.objectName,
      metadataType: target.metadataType,
      targetNodeId: computedNodeId,
      targetNodeKey: nodeKey,
      targetCollection: collection,
      target: collection === 'fields' ? `${target.objectName}.${target.targetName}` : (target.targetName || target.displayLabel),
      scope: sessionState?.scope,
      maxDepth: depth,
    };

    try {
      const response = await fetch("/api/capabilities/change-impact/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const payload = await response.json();
      if (payload.success) {
        state.currentContext = payload.context;
        renderResults(payload.context);
      } else {
        showError(payload.error || "Impact analysis failed.");
      }
    } catch (error) {
      console.error("Impact analysis failed", error);
      showError("Impact analysis failed.");
    }
  }

  function renderResults(context) {
    hideLoading();
    if (!context) {
      showError("No analysis data received.");
      return;
    }

    elements.resultsState?.classList.remove("d-none");
    elements.errorState?.classList.add("d-none");

    elements.contextTargetLabel.textContent =
      context.target?.displayLabel || context.target?.targetName || "-";
    elements.contextScopeLabel.textContent =
      context.scope?.snapshotLabel || "Active Snapshot";
    elements.summaryCards.blastRadius.textContent =
      context.blastRadius?.score !== undefined
        ? `${Math.round((context.blastRadius.score || 0) * 100)}%`
        : "—";
    elements.summaryCards.totalImpacted.textContent =
      context.summary?.stats?.totalImpacted ?? "—";
    elements.summaryCards.highRisk.textContent =
      context.summary?.stats?.highRiskCount ?? "0";
    elements.summaryCards.recommendations.textContent =
      context.summary?.recommendations?.length ?? "0";
    elements.impactItemsSummary.textContent = `${context.summary?.stats?.totalImpacted || 0} impacted items`;

    // Extract data from recipe response
    const rawData = context.raw?.result?.data;
    const inboundClusters = rawData?.inboundClusters || [];
    const outboundClusters = rawData?.outboundClusters || [];
    // Use topInbound/topOutbound (limited to 100 items to prevent UI freeze)
    // Full items can be loaded via drill-down API
    const rawInbound = rawData?.topInbound || rawData?.inboundDependents || rawData?.rawInbound || [];
    const rawOutbound = rawData?.topOutbound || rawData?.outboundDependencies || rawData?.rawOutbound || [];
    // Store counts for drill-down (full counts, not just cached items)
    state.totalInboundCount = rawData?.inboundCount ?? rawInbound.length;
    state.totalOutboundCount = rawData?.outboundCount ?? rawOutbound.length;

    // Cache clusters for filtering and drill-down
    state.cachedClusters = {
      inbound: inboundClusters,
      outbound: outboundClusters,
    };
    state.cachedRawItems = { inbound: rawInbound, outbound: rawOutbound };
    state.activeRefTypeFilter = "ALL";

    // Reset filter buttons to "All"
    const filterContainer = document.getElementById("refTypeFilters");
    if (filterContainer) {
      filterContainer
        .querySelectorAll(".reftype-filter")
        .forEach((b) => b.classList.remove("active"));
      filterContainer
        .querySelector('[data-reftype="ALL"]')
        ?.classList.add("active");
    }

    // Render tree view with clusters (new format) or legacy grouped table
    const tbody = document.getElementById("impactTableBody");
    if (tbody) {
      if (inboundClusters.length > 0 || outboundClusters.length > 0) {
        renderClusterTreeView(tbody, state.cachedClusters);
      } else if (context.impact?.items?.length > 0) {
        renderGroupedImpactTable(context.impact.items, state.cachedClusters);
      } else {
        tbody.innerHTML = `<tr><td colspan="5" class="text-center text-muted py-4">No dependencies found</td></tr>`;
      }
    }

    renderDetailPanel(context);
    renderWorkflowSteps("review-results");

    // Update graph with CLUSTER nodes from recipe response
    if (
      rawData &&
      (inboundClusters.length > 0 || outboundClusters.length > 0)
    ) {
      const graphData = transformClustersToGraphFormat(
        context.target?.targetName || context.target?.displayLabel,
        state.cachedClusters,
      );
      if (graphData.nodes.length > 0) {
        lastGraphData = graphData;
        renderImpactGraph(graphData);
        updateGraphStats(
          {
            totalInbound:
              rawData.inboundSummary?.total || rawInbound.length || 0,
            totalOutbound:
              rawData.outboundSummary?.total || rawOutbound.length || 0,
          },
          state.selectedDepth || 2,
        );
      }
    }

    // Render key findings (from LLM response)
    renderTopFindings(context.summary?.keyPoints || []);
  }

  /**
   * Render key findings in the findings panel
   */
  function renderTopFindings(keyPoints) {
    const container = document.getElementById("topFindings");
    if (!container) return;

    if (!keyPoints || keyPoints.length === 0) {
      container.innerHTML =
        '<div class="text-muted small">No critical findings detected.</div>';
      return;
    }

    // Parse findings for severity
    const severityPattern = /^\[?(CRITICAL|HIGH|MEDIUM|LOW)\]?\s*(.+)$/i;
    const findings = keyPoints.map((point) => {
      const match = point.match(severityPattern);
      if (match) {
        return { severity: match[1].toUpperCase(), message: match[2].trim() };
      }
      return { severity: "INFO", message: point };
    });

    const severityColors = {
      CRITICAL: "danger",
      HIGH: "warning",
      MEDIUM: "info",
      LOW: "secondary",
      INFO: "light",
    };

    container.innerHTML = findings
      .map(
        (f) => `
      <div class="finding-item mb-2 p-2 rounded border-start border-${severityColors[f.severity] || "secondary"} border-3" style="background: var(--bs-${severityColors[f.severity]}-bg-subtle, #f8f9fa);">
        <span class="badge bg-${severityColors[f.severity] || "secondary"} me-2">${f.severity}</span>
        <span class="small">${f.message}</span>
      </div>
    `,
      )
      .join("");
  }

  function renderImpactTable(items) {
    if (!elements.impactTableBody) return;
    if (!items.length) {
      elements.impactTableBody.innerHTML = `
        <tr>
            <td colspan="5">
                <div class="impact-empty-state">
                    <i class="bi bi-inbox display-6 d-block mb-2"></i>
                    No impacted components were discovered for this target.
                </div>
            </td>
        </tr>`;
      return;
    }

    elements.impactTableBody.innerHTML = items
      .map(
        (item) => `
        <tr>
            <td>
                <span class="badge bg-light text-dark text-uppercase">${item.type || "metadata"}</span>
            </td>
            <td>${item.name || item.id?.split("/").pop() || "-"}</td>
            <td class="text-muted small">${item.impactDescription || "Dependency detected"}</td>
            <td class="text-muted small">${item.recommendedAction || "Review dependency"}</td>
            <td>
                <span class="risk-pill ${item.riskLevel || "low"}">${(item.riskLevel || "low").toUpperCase()}</span>
            </td>
        </tr>
    `,
      )
      .join("");
  }

  /**
   * Render grouped impact table with cluster tree view
   * Shows inbound (what depends on target) and outbound (what target depends on)
   * with expandable clusters by type
   */
  function renderGroupedImpactTable(items, clusters) {
    if (!elements.impactTableBody) return;

    const typeIcons = {
      Flow: "bi-diagram-3",
      ApexTrigger: "bi-lightning",
      ApexClass: "bi-code-square",
      Layout: "bi-layout-text-window",
      Report: "bi-file-earmark-bar-graph",
      ValidationRule: "bi-shield-check",
      Field: "bi-input-cursor-text",
      Object: "bi-table",
      Profile: "bi-person-badge",
      PermissionSet: "bi-key",
      CustomField: "bi-input-cursor-text",
      LightningPage: "bi-window",
      FlexiPage: "bi-window",
      Dashboard: "bi-speedometer2",
    };

    const riskColors = {
      high: "danger",
      critical: "danger",
      medium: "warning",
      low: "secondary",
    };

    let html = "";
    let totalItems = 0;

    // Render inbound clusters (what depends on target)
    if (clusters.inbound?.length) {
      html += `<tr class="table-warning"><td colspan="5"><strong><i class="bi bi-arrow-down-left me-2"></i>REFERENCED BY</strong> (components that reference this target)</td></tr>`;

      const sortedInbound = [...clusters.inbound].sort((a, b) => {
        const riskOrder = { high: 0, medium: 1, low: 2 };
        if (riskOrder[a.risk] !== riskOrder[b.risk])
          return riskOrder[a.risk] - riskOrder[b.risk];
        return b.count - a.count;
      });

      sortedInbound.forEach((cluster) => {
        const icon = typeIcons[cluster.type] || "bi-file-earmark";
        const groupId = `cluster_inbound_${cluster.type}`.replace(
          /[^a-z0-9_]/gi,
          "_",
        );
        totalItems += cluster.count;

        html += `
          <tr class="group-header" data-group="${groupId}" style="cursor: pointer;">
            <td colspan="5">
              <div class="d-flex align-items-center justify-content-between">
                <div class="d-flex align-items-center gap-2">
                  <i class="bi bi-chevron-right group-toggle" data-group="${groupId}"></i>
                  <i class="bi ${icon} text-warning"></i>
                  <strong>${getTypeDisplayName(cluster.type)}</strong>
                  <span class="badge bg-warning text-dark">${cluster.count}</span>
                  <span class="badge bg-${riskColors[cluster.risk] || "secondary"}">${cluster.risk?.toUpperCase()}</span>
                </div>
                <div class="d-flex gap-1 flex-wrap">
                  ${formatRefTypes(cluster.byRefType)}
                </div>
              </div>
            </td>
          </tr>
        `;

        // Render top items for this cluster (collapsed by default)
        if (cluster.topItems?.length) {
          cluster.topItems.forEach((item, idx) => {
            const refType = item.refType || "USES";
            const phase = detectExecutionPhase(cluster.type, refType);
            const phaseHtml = phase !== "unknown" ? `<br>${renderPhaseBadge(cluster.type, refType)}` : "";

            html += `
              <tr class="group-item" data-group="${groupId}" style="display: none;">
                <td class="ps-4"><i class="bi ${icon} me-1 text-muted"></i>${getTypeDisplayName(cluster.type)}</td>
                <td><strong>${item.name || item.id?.split("/").pop() || "-"}</strong></td>
                <td><span class="badge ${getRefTypeBadgeClass(refType, null)}">${refType}</span></td>
                <td><span class="text-muted small">Review for impact</span>${phaseHtml}</td>
                <td><span class="badge bg-${riskColors[cluster.risk] || "secondary"}">${cluster.risk}</span></td>
              </tr>
            `;
          });
          // Show "more" indicator if there are more items
          if (cluster.count > cluster.topItems.length) {
            const remaining = cluster.count - cluster.topItems.length;
            html += `
              <tr class="group-item group-more-row" data-group="${groupId}" data-type="${cluster.type}" data-direction="inbound" style="display: none; cursor: pointer;">
                <td colspan="5" class="ps-4 text-primary">
                  <i class="bi bi-plus-circle me-1"></i><strong>Show all ${remaining} more ${getTypeDisplayName(cluster.type)} items</strong>
                </td>
              </tr>
            `;
          }
        }
      });
    }

    // Render outbound clusters (what target depends on)
    if (clusters.outbound?.length) {
      html += `<tr class="table-success"><td colspan="5"><strong><i class="bi bi-arrow-up-right me-2"></i>REFERENCES</strong> (components this target references)</td></tr>`;

      const sortedOutbound = [...clusters.outbound].sort((a, b) => {
        const riskOrder = { high: 0, medium: 1, low: 2 };
        if (riskOrder[a.risk] !== riskOrder[b.risk])
          return riskOrder[a.risk] - riskOrder[b.risk];
        return b.count - a.count;
      });

      sortedOutbound.forEach((cluster) => {
        const icon = typeIcons[cluster.type] || "bi-file-earmark";
        const groupId = `cluster_outbound_${cluster.type}`.replace(
          /[^a-z0-9_]/gi,
          "_",
        );
        totalItems += cluster.count;

        html += `
          <tr class="group-header" data-group="${groupId}" style="cursor: pointer;">
            <td colspan="5">
              <div class="d-flex align-items-center justify-content-between">
                <div class="d-flex align-items-center gap-2">
                  <i class="bi bi-chevron-right group-toggle" data-group="${groupId}"></i>
                  <i class="bi ${icon} text-success"></i>
                  <strong>${getTypeDisplayName(cluster.type)}</strong>
                  <span class="badge bg-success">${cluster.count}</span>
                  <span class="badge bg-${riskColors[cluster.risk] || "secondary"}">${cluster.risk?.toUpperCase()}</span>
                </div>
                <div class="d-flex gap-1 flex-wrap">
                  ${formatRefTypes(cluster.byRefType)}
                </div>
              </div>
            </td>
          </tr>
        `;

        if (cluster.topItems?.length) {
          cluster.topItems.forEach((item, idx) => {
            const refType = item.refType || "USES";
            const phase = detectExecutionPhase(cluster.type, refType);
            const phaseHtml = phase !== "unknown" ? `<br>${renderPhaseBadge(cluster.type, refType)}` : "";

            html += `
              <tr class="group-item" data-group="${groupId}" style="display: none;">
                <td class="ps-4"><i class="bi ${icon} me-1 text-muted"></i>${getTypeDisplayName(cluster.type)}</td>
                <td><strong>${item.name || item.id?.split("/").pop() || "-"}</strong></td>
                <td><span class="badge ${getRefTypeBadgeClass(refType, null)}">${refType}</span></td>
                <td><span class="text-muted small">Target depends on this</span>${phaseHtml}</td>
                <td><span class="badge bg-${riskColors[cluster.risk] || "secondary"}">${cluster.risk}</span></td>
              </tr>
            `;
          });
          if (cluster.count > cluster.topItems.length) {
            const remaining = cluster.count - cluster.topItems.length;
            html += `
              <tr class="group-item group-more-row" data-group="${groupId}" data-type="${cluster.type}" data-direction="outbound" style="display: none; cursor: pointer;">
                <td colspan="5" class="ps-4 text-primary">
                  <i class="bi bi-plus-circle me-1"></i><strong>Show all ${remaining} more ${getTypeDisplayName(cluster.type)} items</strong>
                </td>
              </tr>
            `;
          }
        }
      });
    }

    // Empty state
    if (!html) {
      html = `
        <tr>
          <td colspan="5">
            <div class="impact-empty-state">
              <i class="bi bi-inbox display-6 d-block mb-2"></i>
              No impacted components were discovered for this target.
            </div>
          </td>
        </tr>`;
    }

    elements.impactTableBody.innerHTML = html;

    // Update summary
    if (elements.impactItemsSummary) {
      elements.impactItemsSummary.textContent = `${totalItems} impacted items (${clusters.inbound?.length || 0} inbound, ${clusters.outbound?.length || 0} outbound clusters)`;
    }

    // Wire up tree toggle handlers
    wireTreeToggleHandlers(elements.impactTableBody);
  }

  /**
   * Wire up expand/collapse for tree view
   */
  function wireTreeToggleHandlers(tbody) {
    tbody.querySelectorAll(".group-header").forEach((header) => {
      header.addEventListener("click", () => {
        const groupId = header.dataset.group;
        const toggle = header.querySelector(".group-toggle");
        const items = tbody.querySelectorAll(
          `.group-item[data-group="${groupId}"]`,
        );
        const isCollapsed = toggle.classList.contains("bi-chevron-right");

        if (isCollapsed) {
          // Expand
          toggle.classList.remove("bi-chevron-right");
          toggle.classList.add("bi-chevron-down");
          items.forEach((item) => (item.style.display = ""));
        } else {
          // Collapse
          toggle.classList.remove("bi-chevron-down");
          toggle.classList.add("bi-chevron-right");
          items.forEach((item) => (item.style.display = "none"));
        }
      });
    });

    // Wire up "Show all X more" rows for drill-down
    tbody.querySelectorAll(".group-more-row").forEach((row) => {
      row.addEventListener("click", (e) => {
        e.stopPropagation(); // Prevent header collapse
        expandAllItemsForCluster(tbody, row);
      });
    });
  }

  // === Global helper functions for cluster item rendering ===
  // These are used by both renderClusterTreeView and expandAllItemsForCluster

  const globalRiskColors = {
    high: "danger",
    critical: "danger",
    medium: "warning",
    low: "secondary",
  };

  // Helper to render phase badge (global version)
  function globalRenderPhaseBadge(type, refType) {
    const phase = detectExecutionPhase(type, refType);
    const phaseConfig = EXECUTION_PHASES[phase] || EXECUTION_PHASES.unknown;
    return `<span class="phase-badge ${phaseConfig.cssClass}" title="${phaseConfig.description}">
      <i class="bi ${phaseConfig.icon}"></i>${phaseConfig.label}
    </span>`;
  }

  // Helper to render risk with intent context (global version)
  function globalRenderRiskWithIntent(type, refType, baseRisk) {
    const intent = state.changeIntent || "all";

    if (intent === "VIEW_ONLY_DISABLED") {
      return `<span class="badge bg-${globalRiskColors[baseRisk] || "secondary"}">${(baseRisk || "low").toUpperCase()}</span>`;
    }

    const classification = getImpactClassification(type, refType, intent);
    const reason = generateRiskReason(type, refType, intent);

    let badgeHtml = "";
    if (classification === "will-break") {
      badgeHtml = `<span class="break-indicator will-break"><i class="bi bi-x-circle-fill me-1"></i>BREAKS</span>`;
    } else if (classification === "will-degrade") {
      badgeHtml = `<span class="break-indicator will-degrade"><i class="bi bi-exclamation-triangle-fill me-1"></i>DEGRADES</span>`;
    } else {
      badgeHtml = `<span class="break-indicator safe"><i class="bi bi-check-circle-fill me-1"></i>SAFE</span>`;
    }

    if (reason) {
      badgeHtml += `<div class="risk-reason risk-${classification === "will-break" ? "critical" : classification === "will-degrade" ? "high" : ""}">${reason}</div>`;
    }

    return badgeHtml;
  }

  // Helper to get row class based on intent (global version)
  function globalGetRowClass(type, refType) {
    const intent = state.changeIntent || "all";
    if (intent === "VIEW_ONLY_DISABLED") return "";
    const classification = getImpactClassification(type, refType, intent);
    return classification;
  }

  /**
   * Expand to show ALL items for a cluster (drill-down)
   * Calls API to fetch items beyond the initial top 100
   */
  async function expandAllItemsForCluster(tbody, moreRow) {
    const groupId = moreRow.dataset.group;
    const type = moreRow.dataset.type;
    const direction = moreRow.dataset.direction;
    const clusterKey = `${direction}_${type}`;

    // Show loading state
    moreRow.innerHTML = `<td colspan="5" class="ps-4 text-primary">
      <span class="spinner-border spinner-border-sm me-2"></span>Loading ${type} items...
    </td>`;

    // Get the cluster's icon and risk
    const cluster = (state.cachedClusters?.[direction] || []).find(
      (c) => c.type === type,
    );
    const typeIcons = {
      Flow: "bi-diagram-3",
      ApexTrigger: "bi-lightning",
      ApexClass: "bi-code-square",
      Layout: "bi-layout-text-window",
      Report: "bi-file-earmark-bar-graph",
      ValidationRule: "bi-shield-check",
      Field: "bi-input-cursor-text",
      Object: "bi-table",
      Profile: "bi-person-badge",
      PermissionSet: "bi-key",
    };
    const icon = typeIcons[type] || "bi-file-earmark";
    const risk = cluster?.risk || "low";
    const descText = direction === "inbound" ? "Review for impact" : "Target depends on this";

    // Get already-shown items (topItems) to avoid duplicates
    const existingItems = tbody.querySelectorAll(
      `.group-item[data-group="${groupId}"]:not(.group-more-row)`,
    );
    const shownNames = new Set();
    existingItems.forEach((row) => {
      const nameCell = row.querySelector("td:nth-child(2) strong");
      if (nameCell) shownNames.add(nameCell.textContent);
    });

    try {
      // Call drill-down API to get all items for this type
      const response = await fetch("/api/capabilities/change-impact/drill-down", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId: state.orgId,
          targetNodeId: state.targetNodeId,
          type: type,
          direction: direction,
          offset: 0,
          limit: 500  // Get up to 500 items
        }),
      });

      const result = await response.json();

      if (!result.success || !result.items?.length) {
        moreRow.innerHTML = `<td colspan="5" class="ps-4 text-muted fst-italic">No additional items found</td>`;
        return;
      }

      // Build HTML for items not already shown
      let newRowsHtml = "";
      let addedCount = 0;
      result.items.forEach((item) => {
        const itemName = item.name || item._id?.split("/").pop() || "-";
        if (!shownNames.has(itemName)) {
          const refType = item.refType || item.edgeType || "USES";
          const rowClass = globalGetRowClass(type, refType);
          const phase = detectExecutionPhase(type, refType);
          const phaseHtml = phase !== "unknown" ? `<br>${globalRenderPhaseBadge(type, refType)}` : "";

          newRowsHtml += `
            <tr class="group-item expanded-item ${rowClass}" data-group="${groupId}" style="">
              <td class="ps-4"><i class="bi ${icon} me-1 text-muted"></i>${type}</td>
              <td><strong>${itemName}</strong></td>
              <td><span class="badge ${getRefTypeBadgeClass(refType, null)}">${refType}</span></td>
              <td><span class="text-muted small">${descText}</span>${phaseHtml}</td>
              <td>${globalRenderRiskWithIntent(type, refType, risk)}</td>
            </tr>
          `;
          addedCount++;
        }
      });

      if (addedCount > 0) {
        // Replace the "more" row with the expanded items
        moreRow.outerHTML = newRowsHtml;
        // Mark cluster as fully loaded
        state.loadedClusterItems[clusterKey] = true;
      } else {
        moreRow.innerHTML = `<td colspan="5" class="ps-4 text-muted fst-italic">All items already displayed</td>`;
      }
    } catch (error) {
      console.error("Drill-down API error:", error);
      moreRow.innerHTML = `<td colspan="5" class="ps-4 text-danger">
        <i class="bi bi-exclamation-triangle me-1"></i>Failed to load items: ${error.message}
      </td>`;
    }
  }

  /**
   * Format finding message for better readability
   * - Bold numbers and counts
   * - Highlight metadata type names
   * - Parse embedded lists into bullet points
   */
  function formatFindingMessage(message) {
    if (!message) return "";

    let formatted = message;

    // Bold numbers with context (e.g., "47 flows", "3 triggers")
    formatted = formatted.replace(
      /\b(\d+)\s+(flows?|triggers?|classes?|objects?|fields?|validation rules?|permission sets?|profiles?|reports?|dashboards?|layouts?|pages?|components?|dependencies|references|items?)/gi,
      '<strong>$1</strong> $2'
    );

    // Highlight percentage values
    formatted = formatted.replace(/(\d+(?:\.\d+)?%)/g, '<strong>$1</strong>');

    // Highlight metadata type names in backticks or quotes
    formatted = formatted.replace(/[`']([^`']+)[`']/g, '<code>$1</code>');

    // Parse parenthetical breakdowns (e.g., "(28 flows + 3 triggers)")
    formatted = formatted.replace(
      /\((\d+\s+\w+(?:\s*[+,]\s*\d+\s+\w+)*)\)/g,
      (match, content) => {
        // Split on + or , and format each part
        const parts = content.split(/\s*[+,]\s*/).map(part => {
          return part.replace(/(\d+)\s+(\w+)/g, '<strong>$1</strong> $2');
        });
        return `<span class="text-muted">(${parts.join(' + ')})</span>`;
      }
    );

    // If message contains multiple sentences with ":" followed by details, format as mini-list
    if (formatted.includes(": ") && formatted.length > 100) {
      const colonIdx = formatted.indexOf(": ");
      if (colonIdx > 20 && colonIdx < formatted.length - 20) {
        const header = formatted.substring(0, colonIdx + 1);
        const details = formatted.substring(colonIdx + 2);
        // Check if details look like a list (comma-separated or semicolon-separated)
        if (details.includes(", ") || details.includes("; ")) {
          const separator = details.includes("; ") ? "; " : ", ";
          const items = details.split(separator).filter(item => item.trim());
          if (items.length >= 2 && items.length <= 8) {
            formatted = `${header}<div class="finding-detail"><ul class="finding-detail-list">${items.map(item => `<li>${item.trim()}</li>`).join("")}</ul></div>`;
          }
        }
      }
    }

    return formatted;
  }

  /**
   * Format recommendation text for better readability
   * - Extract action title from long recommendations
   * - Bold action verbs at the start
   * - Format step lists if present
   */
  function formatRecommendation(rec) {
    if (!rec) return "";

    let formatted = rec;

    // If recommendation starts with action verb, bold it
    formatted = formatted.replace(
      /^(Review|Update|Test|Verify|Check|Create|Add|Remove|Modify|Ensure|Validate|Document|Analyze|Monitor|Configure|Implement|Deploy|Consider|Assess)\b/i,
      '<strong>$1</strong>'
    );

    // If there's a dash followed by description, format as title + description
    if (formatted.includes(" — ") || formatted.includes(" - ")) {
      const separator = formatted.includes(" — ") ? " — " : " - ";
      const idx = formatted.indexOf(separator);
      if (idx > 5 && idx < 80) {
        const title = formatted.substring(0, idx);
        const desc = formatted.substring(idx + separator.length);
        // Check if description contains "(Steps: ...)" pattern
        const stepsMatch = desc.match(/\(Steps?:\s*([^)]+)\)/i);
        if (stepsMatch) {
          const beforeSteps = desc.substring(0, desc.indexOf(stepsMatch[0])).trim();
          const steps = stepsMatch[1].split(/,\s*/).filter(s => s.trim());
          if (steps.length >= 2) {
            formatted = `<strong>${title}</strong>${separator}${beforeSteps}`;
          }
        } else {
          formatted = `<strong>${title}</strong>${separator}${desc}`;
        }
      }
    }

    // Bold numbers with context
    formatted = formatted.replace(
      /\b(\d+)\s+(flows?|triggers?|classes?|objects?|fields?|validation rules?|dependencies|items?)/gi,
      '<strong>$1</strong> $2'
    );

    return formatted;
  }

  function renderDetailPanel(context) {
    let topFindings =
      context.summary?.topFindings ||
      context.raw?.result?.data?.analysis?.topFindings ||
      [];
    let keyPoints =
      context.summary?.keyPoints ||
      context.raw?.result?.data?.analysis?.keyPoints ||
      [];
    const recommendations =
      context.summary?.recommendations ||
      context.raw?.result?.data?.analysis?.recommendations ||
      [];

    // Parse severity-tagged findings from keyPoints if topFindings is empty
    // LLM sometimes returns "[CRITICAL] message" format in keyPoints
    if (topFindings.length === 0 && keyPoints.length > 0) {
      const severityPattern = /^\[?(CRITICAL|HIGH|MEDIUM|LOW)\]?\s*(.+)$/i;
      const parsedFindings = [];
      const remainingKeyPoints = [];

      keyPoints.forEach((point) => {
        const match = point.match(severityPattern);
        if (match) {
          parsedFindings.push({
            severity: match[1].toLowerCase(),
            message: match[2].trim(),
          });
        } else {
          remainingKeyPoints.push(point);
        }
      });

      if (parsedFindings.length > 0) {
        topFindings = parsedFindings;
        keyPoints = remainingKeyPoints;
      }
    }

    // Render top findings with severity badges
    const findingsEl = document.getElementById("topFindings");
    if (findingsEl) {
      if (topFindings.length) {
        const severityConfig = {
          critical: {
            icon: "bi-exclamation-octagon-fill",
            bg: "danger",
            text: "white",
          },
          high: {
            icon: "bi-exclamation-triangle-fill",
            bg: "warning",
            text: "dark",
          },
          medium: { icon: "bi-info-circle-fill", bg: "info", text: "white" },
          low: { icon: "bi-check-circle-fill", bg: "secondary", text: "white" },
        };

        findingsEl.innerHTML = topFindings
          .map((finding) => {
            const severity = (finding.severity || "medium").toLowerCase();
            const config = severityConfig[severity] || severityConfig.medium;
            const formattedMessage = formatFindingMessage(finding.message);
            return `
            <div class="finding-item finding-${severity}">
              <div class="d-flex align-items-start gap-2">
                <span class="badge bg-${config.bg} text-${config.text} finding-badge">
                  <i class="bi ${config.icon} me-1"></i>${severity.toUpperCase()}
                </span>
                <div class="finding-message">${formattedMessage}</div>
              </div>
            </div>
          `;
          })
          .join("");
      } else {
        findingsEl.innerHTML =
          '<div class="text-muted small">No critical findings detected.</div>';
      }
    }

    // Render remaining key points (those without severity tags)
    elements.summaryKeyPoints.innerHTML = keyPoints.length
      ? `<ul class="key-points-list">${keyPoints.map((point) => `<li>${formatFindingMessage(point)}</li>`).join("")}</ul>`
      : '<p class="text-muted">Analysis complete.</p>';

    // Render recommendations with formatting
    elements.recommendationsList.innerHTML = recommendations.length
      ? recommendations.map((rec) => `<li>${formatRecommendation(rec)}</li>`).join("")
      : "<li>No recommendations generated.</li>";

    // Advance workflow to "Take Action" step
    renderWorkflowSteps("take-action");
  }

  function showLoading() {
    elements.resultsState?.classList.add("d-none");
    elements.errorState?.classList.add("d-none");
    elements.loadingState?.classList.remove("d-none");
  }

  function hideLoading() {
    elements.loadingState?.classList.add("d-none");
  }

  function showError(message) {
    hideLoading();
    elements.resultsState?.classList.add("d-none");
    if (elements.errorState && elements.errorMessage) {
      elements.errorState.classList.remove("d-none");
      elements.errorMessage.textContent = message;
    }
  }

  function wireActions() {
    document
      .getElementById("exportReportBtn")
      ?.addEventListener("click", exportReport);
    document
      .getElementById("shareContextBtn")
      ?.addEventListener("click", shareContext);
    document
      .getElementById("btnExportSummary")
      ?.addEventListener("click", exportReport);
    document
      .getElementById("btnShareImpact")
      ?.addEventListener("click", shareContext);
    document
      .getElementById("btnGenerateReport")
      ?.addEventListener("click", generateHtmlReport);
    document
      .getElementById("btnSimulateChange")
      ?.addEventListener("click", openSimulateChangeModal);
    document
      .getElementById("explainImpactBtn")
      ?.addEventListener("click", () => {
        document
          .getElementById("summaryKeyPoints")
          ?.scrollIntoView({ behavior: "smooth" });
      });
    document
      .getElementById("generateSummaryBtn")
      ?.addEventListener("click", exportReport);
    document.getElementById("warmGraphBtn")?.addEventListener("click", () => {
      document
        .getElementById("graphViewSection")
        ?.scrollIntoView({ behavior: "smooth" });
    });
    document
      .getElementById("openGraphBtn")
      ?.addEventListener("click", openFullScreenGraph);
    document
      .getElementById("graphFitBtn")
      ?.addEventListener("click", () => graphInstance?.fit());
    document
      .getElementById("graphFullscreenBtn")
      ?.addEventListener("click", openFullScreenGraph);
    document
      .getElementById("fullScreenFitBtn")
      ?.addEventListener("click", () => fullScreenGraphInstance?.fit());

    // Wire up the Analyze button in target panel - ONLY runs LLM recipe (graph already loaded)
    const analyzeBtn = document.getElementById("runAnalysisBtn");
    if (analyzeBtn) {
      analyzeBtn.addEventListener("click", () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector(
            'input[name="depthOption"]:checked',
          );
          const depth = depthRadio
            ? parseInt(depthRadio.value, 10)
            : state.selectedDepth || 2;
          runImpactAnalysis(state.selectedTarget, depth);
        }
      });
    }

    // Wire up the Run Full Analysis button (results panel)
    const fullAnalysisBtn = document.getElementById("runFullAnalysisBtn");
    if (fullAnalysisBtn) {
      fullAnalysisBtn.addEventListener("click", () => {
        if (state.selectedTarget) {
          const depthRadio = document.querySelector(
            'input[name="depthOptionResults"]:checked',
          );
          const depth = depthRadio
            ? parseInt(depthRadio.value, 10)
            : state.selectedDepth || 2;
          state.selectedDepth = depth;
          runImpactAnalysis(state.selectedTarget, depth);
        } else {
          showError("Please select a target first.");
        }
      });
    }

    // Wire up refType filter buttons
    wireRefTypeFilters();

    // Wire up Change Intent selector
    wireChangeIntentSelector();

    // Wire up Impact Diff toggle
    wireImpactDiff();
  }

  /**
   * Wire up Impact Diff panel toggle and view switching
   */
  function wireImpactDiff() {
    const toggleBtn = document.getElementById("toggleDiffBtn");
    const diffPanel = document.getElementById("impactDiffPanel");
    const diffBtnText = document.getElementById("diffBtnText");
    const diffViewRadios = document.querySelectorAll('input[name="diffView"]');

    if (!toggleBtn || !diffPanel) return;

    // Toggle diff panel visibility
    toggleBtn.addEventListener("click", () => {
      const isVisible = !diffPanel.classList.contains("d-none");
      if (isVisible) {
        diffPanel.classList.add("d-none");
        diffBtnText.textContent = "Show Diff";
      } else {
        diffPanel.classList.remove("d-none");
        diffBtnText.textContent = "Hide Diff";
        renderImpactDiff();
      }
    });

    // Wire up view toggle
    diffViewRadios.forEach((radio) => {
      radio.addEventListener("change", () => {
        renderImpactDiff();
      });
    });
  }

  /**
   * Render Impact Diff content based on selected view
   */
  function renderImpactDiff() {
    const diffContent = document.getElementById("diffContent");
    const selectedView =
      document.querySelector('input[name="diffView"]:checked')?.value ||
      "after";

    if (!diffContent || !state.cachedRawItems) {
      diffContent.innerHTML =
        '<p class="text-muted">No impact data available. Run analysis first.</p>';
      return;
    }

    const intent = state.changeIntent;
    const intentConfig = CHANGE_INTENT_CONFIG[intent];
    const targetName =
      state.selectedTarget?.targetName ||
      state.selectedTarget?.displayLabel ||
      "Unknown";

    // Compute impact classification for all items
    const allItems = [...(state.cachedRawItems.inbound || [])];
    const classified = {
      willBreak: [],
      willDegrade: [],
      safe: [],
    };

    allItems.forEach((item) => {
      const refType = item.refType || item.edgeType || "USES";
      const classification = getImpactClassification(
        item.type,
        refType,
        intent,
      );
      if (classification === "will-break") {
        classified.willBreak.push({
          ...item,
          reason: generateRiskReason(item.type, refType, intent),
        });
      } else if (classification === "will-degrade") {
        classified.willDegrade.push({
          ...item,
          reason: generateRiskReason(item.type, refType, intent),
        });
      } else {
        classified.safe.push(item);
      }
    });

    let html = "";

    if (selectedView === "before") {
      html = renderBeforeView(targetName, allItems);
    } else if (selectedView === "after") {
      html = renderAfterView(targetName, intentConfig, classified);
    } else if (selectedView === "compare") {
      html = renderCompareView(targetName, intentConfig, allItems, classified);
    }

    diffContent.innerHTML = html;
  }

  /**
   * Render "Before" state - current state without any changes
   */
  function renderBeforeView(targetName, allItems) {
    const typeGroups = {};
    allItems.forEach((item) => {
      const type = item.type || "Unknown";
      if (!typeGroups[type]) typeGroups[type] = [];
      typeGroups[type].push(item);
    });

    let html = `
      <div class="diff-section">
        <div class="diff-section-title">
          <i class="bi bi-check-circle text-success"></i>
          Current State: ${targetName}
        </div>
        <p class="text-muted small mb-3">
          ${allItems.length} dependencies exist. All are functional in the current state.
        </p>
    `;

    Object.entries(typeGroups).forEach(([type, items]) => {
      html += `
        <div class="mb-2">
          <strong>${type}</strong> <span class="badge bg-secondary">${items.length}</span>
          <ul class="diff-list">
            ${items
              .slice(0, 5)
              .map(
                (item) => `
              <li class="diff-unchanged">
                <i class="bi bi-check me-1 text-success"></i>${item.name || "Unknown"}
                <span class="badge bg-light text-dark ms-2">${item.refType || "USES"}</span>
              </li>
            `,
              )
              .join("")}
            ${items.length > 5 ? `<li class="text-muted fst-italic">+ ${items.length - 5} more...</li>` : ""}
          </ul>
        </div>
      `;
    });

    html += "</div>";
    return html;
  }

  /**
   * Render "After" state - predicted state after the change
   */
  function renderAfterView(targetName, intentConfig, classified) {
    const totalImpacted =
      classified.willBreak.length + classified.willDegrade.length;

    let html = `
      <div class="diff-stats">
        <div class="diff-stat breaks">
          <div class="value">${classified.willBreak.length}</div>
          <div class="label">Will Break</div>
        </div>
        <div class="diff-stat degrades">
          <div class="value">${classified.willDegrade.length}</div>
          <div class="label">Will Degrade</div>
        </div>
        <div class="diff-stat safe">
          <div class="value">${classified.safe.length}</div>
          <div class="label">Safe</div>
        </div>
      </div>
    `;

    if (classified.willBreak.length > 0) {
      html += `
        <div class="diff-section">
          <div class="diff-section-title text-danger">
            <i class="bi bi-x-circle-fill"></i>
            Will Break (${classified.willBreak.length})
          </div>
          <ul class="diff-list">
            ${classified.willBreak
              .map(
                (item) => `
              <li class="diff-removed">
                <div class="d-flex justify-content-between align-items-start">
                  <div>
                    <strong>${item.type}</strong>: ${item.name || "Unknown"}
                    <span class="badge bg-danger ms-2">${item.refType || "USES"}</span>
                  </div>
                </div>
                ${item.reason ? `<div class="risk-reason risk-critical mt-1">${item.reason}</div>` : ""}
              </li>
            `,
              )
              .join("")}
          </ul>
        </div>
      `;
    }

    if (classified.willDegrade.length > 0) {
      html += `
        <div class="diff-section">
          <div class="diff-section-title text-warning">
            <i class="bi bi-exclamation-triangle-fill"></i>
            Will Degrade (${classified.willDegrade.length})
          </div>
          <ul class="diff-list">
            ${classified.willDegrade
              .map(
                (item) => `
              <li class="diff-changed">
                <div class="d-flex justify-content-between align-items-start">
                  <div>
                    <strong>${item.type}</strong>: ${item.name || "Unknown"}
                    <span class="badge bg-warning text-dark ms-2">${item.refType || "USES"}</span>
                  </div>
                </div>
                ${item.reason ? `<div class="risk-reason risk-high mt-1">${item.reason}</div>` : ""}
              </li>
            `,
              )
              .join("")}
          </ul>
        </div>
      `;
    }

    if (classified.safe.length > 0) {
      html += `
        <div class="diff-section">
          <div class="diff-section-title text-success">
            <i class="bi bi-check-circle-fill"></i>
            Safe (${classified.safe.length})
          </div>
          <ul class="diff-list">
            ${classified.safe
              .slice(0, 5)
              .map(
                (item) => `
              <li class="diff-added">
                <strong>${item.type}</strong>: ${item.name || "Unknown"}
                <span class="badge bg-success ms-2">${item.refType || "USES"}</span>
              </li>
            `,
              )
              .join("")}
            ${classified.safe.length > 5 ? `<li class="text-muted fst-italic">+ ${classified.safe.length - 5} more safe items...</li>` : ""}
          </ul>
        </div>
      `;
    }

    return html;
  }

  /**
   * Render side-by-side comparison view
   */
  function renderCompareView(targetName, intentConfig, allItems, classified) {
    const intentLabel = intentConfig?.label || "Change";

    return `
      <div class="diff-stats">
        <div class="diff-stat breaks">
          <div class="value">${classified.willBreak.length}</div>
          <div class="label">Will Break</div>
        </div>
        <div class="diff-stat degrades">
          <div class="value">${classified.willDegrade.length}</div>
          <div class="label">Will Degrade</div>
        </div>
        <div class="diff-stat safe">
          <div class="value">${classified.safe.length}</div>
          <div class="label">Unaffected</div>
        </div>
      </div>

      <div class="diff-compare-grid">
        <div class="diff-column before">
          <div class="diff-column-header">
            <i class="bi bi-check-circle me-1"></i> BEFORE (Current)
          </div>
          <div class="diff-column-content">
            <div class="text-success fw-bold mb-2">${allItems.length} Working Dependencies</div>
            <ul class="diff-list">
              ${allItems
                .slice(0, 8)
                .map(
                  (item) => `
                <li class="diff-unchanged small py-1">
                  <i class="bi bi-check text-success me-1"></i>
                  ${item.type}: ${item.name || "Unknown"}
                </li>
              `,
                )
                .join("")}
              ${allItems.length > 8 ? `<li class="text-muted fst-italic small">+ ${allItems.length - 8} more...</li>` : ""}
            </ul>
          </div>
        </div>
        <div class="diff-column after">
          <div class="diff-column-header">
            <i class="bi bi-exclamation-triangle me-1"></i> AFTER (${intentLabel})
          </div>
          <div class="diff-column-content">
            ${
              classified.willBreak.length > 0
                ? `
              <div class="text-danger fw-bold mb-2">${classified.willBreak.length} Will Break</div>
              <ul class="diff-list">
                ${classified.willBreak
                  .slice(0, 4)
                  .map(
                    (item) => `
                  <li class="diff-removed small py-1">
                    <i class="bi bi-x-circle text-danger me-1"></i>
                    ${item.type}: ${item.name || "Unknown"}
                  </li>
                `,
                  )
                  .join("")}
                ${classified.willBreak.length > 4 ? `<li class="text-muted fst-italic small">+ ${classified.willBreak.length - 4} more...</li>` : ""}
              </ul>
            `
                : '<div class="text-success">No breaking changes</div>'
            }

            ${
              classified.willDegrade.length > 0
                ? `
              <div class="text-warning fw-bold mb-2 mt-2">${classified.willDegrade.length} Will Degrade</div>
              <ul class="diff-list">
                ${classified.willDegrade
                  .slice(0, 3)
                  .map(
                    (item) => `
                  <li class="diff-changed small py-1">
                    <i class="bi bi-exclamation-triangle text-warning me-1"></i>
                    ${item.type}: ${item.name || "Unknown"}
                  </li>
                `,
                  )
                  .join("")}
                ${classified.willDegrade.length > 3 ? `<li class="text-muted fst-italic small">+ ${classified.willDegrade.length - 3} more...</li>` : ""}
              </ul>
            `
                : ""
            }
          </div>
        </div>
      </div>
    `;
  }

  /**
   * Wire up Change Intent selector radio buttons
   */
  function wireChangeIntentSelector() {
    const intentRadios = document.querySelectorAll(
      'input[name="changeIntent"]',
    );
    const explanationEl = document.getElementById("intentExplanation");
    const explanationTextEl = document.getElementById("intentExplanationText");
    const toggleDiffBtn = document.getElementById("toggleDiffBtn");
    const diffPanel = document.getElementById("impactDiffPanel");

    intentRadios.forEach((radio) => {
      radio.addEventListener("change", (e) => {
        const intent = e.target.value;
        state.changeIntent = intent;

        // Update explanation text and styling
        const config = CHANGE_INTENT_CONFIG[intent];
        if (config && explanationEl && explanationTextEl) {
          explanationTextEl.textContent = config.explanation;
          explanationEl.className =
            "intent-explanation mt-2 small " + (config.cssClass || "");
        }

        // Enable/disable Show Diff button based on intent
        if (toggleDiffBtn) {
          if (intent !== "VIEW_ONLY_DISABLED") {
            toggleDiffBtn.disabled = false;
            toggleDiffBtn.classList.add("btn-icon-active");
          } else {
            toggleDiffBtn.disabled = true;
            toggleDiffBtn.classList.remove("btn-icon-active");
            // Hide diff panel when switching to "View Only"
            if (diffPanel) {
              diffPanel.classList.add("d-none");
              document.getElementById("diffBtnText").textContent = "Show Diff";
            }
          }
        }

        // Re-render clusters with new intent context
        if (state.cachedClusters) {
          const tbody = document.getElementById("impactTableBody");
          if (tbody) {
            renderClusterTreeView(tbody, state.cachedClusters);
          }
        }

        // Update summary stats to reflect intent impact
        updateIntentImpactSummary();

        // Update diff if visible
        if (diffPanel && !diffPanel.classList.contains("d-none")) {
          renderImpactDiff();
        }
      });
    });
  }

  /**
   * Update summary cards to reflect current change intent impact
   */
  function updateIntentImpactSummary() {
    if (state.changeIntent === "VIEW_ONLY_DISABLED" || !state.cachedRawItems)
      return;

    const allItems = [
      ...(state.cachedRawItems.inbound || []),
      ...(state.cachedRawItems.outbound || []),
    ];
    let willBreakCount = 0;
    let willDegradeCount = 0;

    allItems.forEach((item) => {
      const classification = getImpactClassification(
        item.type,
        item.refType || item.edgeType || "USES",
        state.changeIntent,
      );
      if (classification === "will-break") willBreakCount++;
      if (classification === "will-degrade") willDegradeCount++;
    });

    // Update high risk count based on intent
    if (elements.summaryCards.highRisk) {
      elements.summaryCards.highRisk.textContent = willBreakCount;
      elements.summaryCards.highRisk
        .closest(".overview-card")
        ?.querySelector(".label")?.textContent &&
        (elements.summaryCards.highRisk
          .closest(".overview-card")
          .querySelector(".label").textContent = "Will Break");
    }
  }

  function exportReport() {
    if (!state.currentContext) {
      alert("Run change impact analysis first.");
      return;
    }
    const blob = new Blob([JSON.stringify(state.currentContext, null, 2)], {
      type: "application/json",
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `change-impact-${state.currentContext.target?.targetName || "target"}.json`;
    link.click();
    URL.revokeObjectURL(url);
  }

  async function shareContext() {
    if (!navigator.clipboard || !state.currentContext) {
      exportReport();
      return;
    }
    try {
      await navigator.clipboard.writeText(
        JSON.stringify(state.currentContext, null, 2),
      );
      alert("Analysis copied to clipboard.");
    } catch (error) {
      console.warn("Clipboard permission denied, exporting instead.");
      exportReport();
    }
  }

  /**
   * Generate a formatted HTML report for download/print
   */
  function generateHtmlReport() {
    if (!state.currentContext) {
      alert("Run change impact analysis first.");
      return;
    }

    const ctx = state.currentContext || {};
    const targetName =
      ctx.target?.targetName || ctx.target?.displayLabel || "Unknown Target";
    const timestamp = new Date().toLocaleString();

    // Parse findings from keyPoints
    let findings = [];
    const keyPoints = ctx.summary?.keyPoints || [];
    const severityPattern = /^\[?(CRITICAL|HIGH|MEDIUM|LOW)\]?\s*(.+)$/i;
    keyPoints.forEach((point) => {
      const match = point.match(severityPattern);
      if (match) {
        findings.push({
          severity: match[1].toUpperCase(),
          message: match[2].trim(),
        });
      }
    });

    // Build findings HTML
    let findingsHtml = findings.length
      ? findings
          .map(
            (f) =>
              `<div class="finding ${f.severity.toLowerCase()}"><span class="badge">${f.severity}</span> ${f.message}</div>`,
          )
          .join("")
      : "<p>No critical findings detected.</p>";

    // Build recommendations HTML
    const recommendations = ctx.summary?.recommendations || [];
    let recsHtml = recommendations.length
      ? "<ol>" + recommendations.map((r) => `<li>${r}</li>`).join("") + "</ol>"
      : "<p>No recommendations generated.</p>";

    const html = `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>Change Analysis Report - ${targetName}</title>
  <style>
    * { box-sizing: border-box; }
    body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 900px; margin: 0 auto; padding: 40px 20px; color: #1f2937; line-height: 1.6; }
    h1 { color: #111827; border-bottom: 3px solid #4f46e5; padding-bottom: 12px; }
    h2 { color: #374151; margin-top: 32px; }
    .meta { color: #6b7280; font-size: 0.9rem; margin-bottom: 24px; }
    .summary-cards { display: grid; grid-template-columns: repeat(4, 1fr); gap: 16px; margin: 24px 0; }
    .card { background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; text-align: center; }
    .card .value { font-size: 2rem; font-weight: 700; color: #111827; }
    .card .label { font-size: 0.8rem; color: #6b7280; text-transform: uppercase; }
    .finding { padding: 12px 16px; margin: 8px 0; border-radius: 8px; border-left: 4px solid; }
    .finding.critical { background: #fef2f2; border-color: #dc2626; }
    .finding.high { background: #fffbeb; border-color: #f59e0b; }
    .finding.medium { background: #ecfeff; border-color: #06b6d4; }
    .finding.low { background: #f8fafc; border-color: #64748b; }
    .badge { display: inline-block; padding: 2px 8px; border-radius: 4px; font-size: 0.75rem; font-weight: 700; margin-right: 8px; color: white; }
    .finding.critical .badge { background: #dc2626; }
    .finding.high .badge { background: #f59e0b; color: #111; }
    .finding.medium .badge { background: #06b6d4; }
    .finding.low .badge { background: #64748b; }
    ol { padding-left: 20px; }
    li { margin: 8px 0; }
    .footer { margin-top: 48px; padding-top: 24px; border-top: 1px solid #e5e7eb; color: #9ca3af; font-size: 0.85rem; text-align: center; }
    @media print { body { padding: 20px; } .summary-cards { grid-template-columns: repeat(2, 1fr); } }
  </style>
</head>
<body>
  <h1>Change Analysis Report</h1>
  <div class="meta">
    <strong>Target:</strong> ${targetName} &nbsp;|&nbsp;
    <strong>Generated:</strong> ${timestamp} &nbsp;|&nbsp;
    <strong>Org:</strong> ${state.orgName || state.orgId || "Unknown"}
  </div>

  <div class="summary-cards">
    <div class="card">
      <div class="value">${ctx.blastRadius?.score ? Math.round(ctx.blastRadius.score * 100) + "%" : "-"}</div>
      <div class="label">Blast Radius</div>
    </div>
    <div class="card">
      <div class="value">${ctx.summary?.stats?.totalImpacted || 0}</div>
      <div class="label">Total Impacted</div>
    </div>
    <div class="card">
      <div class="value">${findings.filter((f) => f.severity === "CRITICAL" || f.severity === "HIGH").length}</div>
      <div class="label">High Risk</div>
    </div>
    <div class="card">
      <div class="value">${recommendations.length}</div>
      <div class="label">Recommendations</div>
    </div>
  </div>

  <h2>Key Findings</h2>
  ${findingsHtml}

  <h2>Recommendations</h2>
  ${recsHtml}

  <div class="footer">
    Generated by MetaIntelligence Change Analysis<br>
    This report is based on static metadata analysis and should be validated in a sandbox environment.
  </div>
</body>
</html>`;

    // Download as HTML file
    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `impact-report-${targetName.replace(/[^a-z0-9]/gi, "-")}-${Date.now()}.html`;
    link.click();
    URL.revokeObjectURL(url);
  }

  /**
   * Open simulate change modal - with two modes:
   * 1. Structural Mode (Object-level): blast radius, patterns, not field-precise
   * 2. Cause/Effect Mode (Field-level): precise, deterministic
   */
  function openSimulateChangeModal() {
    if (!state.currentContext && !state.selectedTarget) {
      alert("Select a target first.");
      return;
    }

    const target = state.selectedTarget || state.currentContext?.target;
    const targetName =
      target?.targetName ||
      target?.displayLabel ||
      state.currentContext?.raw?.result?.data?.target ||
      "Unknown";
    const isField = targetName.includes(".");
    const objectName = isField ? targetName.split(".")[0] : targetName;

    const modal = document.createElement("div");
    modal.id = "simulateChangeModal";
    modal.style.cssText = `
      position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
      background: rgba(0,0,0,0.6); z-index: 10000;
      display: flex; align-items: center; justify-content: center;
    `;

    // Build field selector if at object level
    const fieldSelectorHtml = !isField
      ? `
      <div style="margin-bottom: 20px;">
        <label style="display: block; font-weight: 600; margin-bottom: 8px;">Simulation Mode</label>
        <div style="display: flex; gap: 8px; margin-bottom: 12px;">
          <button type="button" class="sim-mode-btn active" data-mode="structural" style="flex: 1; padding: 10px; border: 2px solid #4f46e5; background: rgba(79,70,229,0.1); border-radius: 8px; cursor: pointer; font-weight: 500;">
            <i class="bi bi-diagram-3 me-1"></i>Structural<br>
            <small style="font-weight: normal; opacity: 0.7;">Object-level blast radius</small>
          </button>
          <button type="button" class="sim-mode-btn" data-mode="precise" style="flex: 1; padding: 10px; border: 2px solid #e5e7eb; background: white; border-radius: 8px; cursor: pointer; font-weight: 500;">
            <i class="bi bi-crosshair me-1"></i>Precise<br>
            <small style="font-weight: normal; opacity: 0.7;">Field-level cause/effect</small>
          </button>
        </div>
        <div id="fieldSelectorContainer" style="display: none;">
          <label style="display: block; font-weight: 600; margin-bottom: 8px;">Select Field</label>
          <input type="text" id="simFieldInput" placeholder="Enter field name (e.g., ${objectName}.Status)"
            style="width: 100%; padding: 10px 12px; border: 1px solid #e5e7eb; border-radius: 8px;"
            list="simFieldList">
          <datalist id="simFieldList"></datalist>
          <small style="color: #6b7280;">Type Object.Field or select from suggestions</small>
        </div>
      </div>
    `
      : "";

    const modeInfoHtml = !isField
      ? `
      <div id="structuralModeInfo" style="background: #f0f9ff; border: 1px solid #0ea5e9; border-radius: 8px; padding: 12px; margin-bottom: 20px;">
        <div style="display: flex; gap: 8px; align-items: start;">
          <i class="bi bi-info-circle-fill" style="color: #0ea5e9;"></i>
          <div style="font-size: 0.9rem;">
            <strong>Structural Mode</strong><br>
            Shows blast radius at object level. For precise cause→effect analysis, switch to Precise mode and select a specific field.
          </div>
        </div>
      </div>
      <div id="preciseModeInfo" style="display: none; background: #f0fdf4; border: 1px solid #22c55e; border-radius: 8px; padding: 12px; margin-bottom: 20px;">
        <div style="display: flex; gap: 8px; align-items: start;">
          <i class="bi bi-check-circle-fill" style="color: #22c55e;"></i>
          <div style="font-size: 0.9rem;">
            <strong>Precise Mode</strong><br>
            Field-level simulation shows exact cause→effect: what will break, what will lose display, with deterministic accuracy.
          </div>
        </div>
      </div>
    `
      : `
      <div style="background: #f0fdf4; border: 1px solid #22c55e; border-radius: 8px; padding: 12px; margin-bottom: 20px;">
        <div style="display: flex; gap: 8px; align-items: start;">
          <i class="bi bi-check-circle-fill" style="color: #22c55e;"></i>
          <div style="font-size: 0.9rem;">
            <strong>Field-Level Simulation</strong><br>
            Precise cause→effect analysis for <code>${targetName}</code>
          </div>
        </div>
      </div>
    `;

    modal.innerHTML = `
      <div style="background: white; border-radius: 16px; width: 90%; max-width: 600px; max-height: 85vh; overflow: hidden; box-shadow: 0 25px 50px rgba(0,0,0,0.25);">
        <div style="padding: 20px 24px; background: linear-gradient(135deg, #4f46e5, #7c3aed); color: white;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <h4 style="margin: 0;"><i class="bi bi-play-circle me-2"></i>Simulate Change</h4>
            <button onclick="document.getElementById('simulateChangeModal').remove()" style="background: rgba(255,255,255,0.2); border: none; color: white; width: 32px; height: 32px; border-radius: 8px; cursor: pointer; font-size: 1.2rem;">&times;</button>
          </div>
          <p style="margin: 8px 0 0; opacity: 0.9; font-size: 0.9rem;">Preview the impact of changes before making them</p>
        </div>
        <div style="padding: 24px; overflow-y: auto; max-height: calc(85vh - 100px);">
          <div style="margin-bottom: 20px;">
            <label style="display: block; font-weight: 600; margin-bottom: 8px;">Target</label>
            <input type="text" id="simTargetDisplay" value="${targetName}" readonly style="width: 100%; padding: 10px 12px; border: 1px solid #e5e7eb; border-radius: 8px; background: #f9fafb;">
          </div>

          ${fieldSelectorHtml}
          ${modeInfoHtml}

          <div style="margin-bottom: 20px;">
            <label style="display: block; font-weight: 600; margin-bottom: 8px;">Change Type</label>
            <select id="simChangeType" style="width: 100%; padding: 10px 12px; border: 1px solid #e5e7eb; border-radius: 8px;">
              <option value="modify">Modify (change field type, picklist values, etc.)</option>
              <option value="rename">Rename (change API name)</option>
              <option value="delete">Delete (remove from org)</option>
              <option value="deprecate">Deprecate (mark for removal)</option>
            </select>
          </div>
          <div style="margin-bottom: 20px;">
            <label style="display: block; font-weight: 600; margin-bottom: 8px;">Description (optional)</label>
            <textarea id="simDescription" rows="2" placeholder="Describe the planned change..." style="width: 100%; padding: 10px 12px; border: 1px solid #e5e7eb; border-radius: 8px; resize: vertical;"></textarea>
          </div>
          <div style="display: flex; gap: 12px;">
            <button onclick="runSimulation()" style="flex: 1; padding: 12px; background: #4f46e5; color: white; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">
              <i class="bi bi-play-fill me-1"></i>Run Simulation
            </button>
            <button onclick="document.getElementById('simulateChangeModal').remove()" style="padding: 12px 24px; background: #f3f4f6; color: #374151; border: none; border-radius: 8px; font-weight: 600; cursor: pointer;">
              Cancel
            </button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    // Wire up mode toggle buttons (only for object-level)
    if (!isField) {
      modal.querySelectorAll(".sim-mode-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          modal.querySelectorAll(".sim-mode-btn").forEach((b) => {
            b.style.borderColor = "#e5e7eb";
            b.style.background = "white";
            b.classList.remove("active");
          });
          btn.style.borderColor = "#4f46e5";
          btn.style.background = "rgba(79,70,229,0.1)";
          btn.classList.add("active");

          const mode = btn.dataset.mode;
          const fieldContainer = document.getElementById(
            "fieldSelectorContainer",
          );
          const structuralInfo = document.getElementById("structuralModeInfo");
          const preciseInfo = document.getElementById("preciseModeInfo");

          if (mode === "precise") {
            fieldContainer.style.display = "block";
            structuralInfo.style.display = "none";
            preciseInfo.style.display = "block";
          } else {
            fieldContainer.style.display = "none";
            structuralInfo.style.display = "block";
            preciseInfo.style.display = "none";
          }
        });
      });
    }

    // Close on background click
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.remove();
    });

    // Close on Escape
    const escHandler = (e) => {
      if (e.key === "Escape") {
        modal.remove();
        document.removeEventListener("keydown", escHandler);
      }
    };
    document.addEventListener("keydown", escHandler);
  }

  // Global function for simulation button
  window.runSimulation = async function () {
    const changeType =
      document.getElementById("simChangeType")?.value || "modify";
    const description = document.getElementById("simDescription")?.value || "";

    // Check if precise mode is selected (object-level only)
    const preciseBtn = document.querySelector(
      '.sim-mode-btn[data-mode="precise"].active',
    );
    const isPreciseMode = !!preciseBtn;
    const fieldInput = document.getElementById("simFieldInput")?.value?.trim();

    // Get target - use field input if in precise mode
    const target = state.selectedTarget || state.currentContext?.target;
    let targetName =
      target?.targetName ||
      target?.displayLabel ||
      state.currentContext?.raw?.result?.data?.target ||
      "";

    // In precise mode, use the field input
    if (isPreciseMode && fieldInput) {
      targetName = fieldInput;
    } else if (isPreciseMode && !fieldInput) {
      alert(
        "Please enter a field name for precise simulation (e.g., Lead.Status)",
      );
      return;
    }

    // Close modal
    document.getElementById("simulateChangeModal")?.remove();

    console.log("Running simulation:", {
      changeType,
      targetName,
      isPreciseMode,
      orgId: state.orgId,
    });

    if (!targetName) {
      alert("No target selected. Please run an analysis first.");
      return;
    }

    if (!state.orgId) {
      alert("No organization selected.");
      return;
    }

    // Check if this is a field (Object.Field format) or an object
    const isField = targetName.includes(".");

    // Show loading in table
    const tbody = document.getElementById("impactTableBody");
    if (tbody) {
      tbody.innerHTML = `<tr><td colspan="5" class="text-center py-4"><div class="spinner-border text-warning" role="status"></div><br><strong class="text-warning">Running ${changeType.toUpperCase()} Simulation on ${targetName}...</strong></td></tr>`;
    }

    try {
      let result;

      if (isField) {
        // Use the hypothetical API for fields (detailed willBreak/willLoseDisplay)
        const response = await fetch("/api/graph/hypothetical", {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            orgId: state.orgId,
            field: targetName,
            action: changeType,
          }),
        });
        result = await response.json();
      } else {
        // For objects, use the change-impact analyze with changeType
        const nodeKey = targetName;
        const targetNodeId = `org_${state.orgId}_objects/${nodeKey}`;

        const response = await fetch(
          "/api/capabilities/change-impact/analyze",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              orgId: state.orgId,
              target: targetName,
              targetName: targetName,
              targetNodeId: targetNodeId,
              targetNodeKey: nodeKey,
              targetType: "Object",
              changeType: changeType,
              maxDepth: state.selectedDepth || 2,
              displayLabel: targetName,
            }),
          },
        );
        const payload = await response.json();

        if (payload.success) {
          // Convert to simulation result format
          const ctx = payload.context;
          const totalImpacted = ctx.summary?.stats?.totalImpacted || 0;

          // Build simulation-style result from change-impact data
          result = {
            success: true,
            riskLevel:
              totalImpacted > 100
                ? "CRITICAL"
                : totalImpacted > 50
                  ? "HIGH"
                  : totalImpacted > 10
                    ? "MEDIUM"
                    : "LOW",
            recommendation: `${changeType.toUpperCase()} on ${targetName} will affect ${totalImpacted} dependencies. ${changeType === "delete" ? "Deletion is not recommended." : "Review all dependencies before proceeding."}`,
            summary: {
              willBreak: ctx.summary?.stats?.highRiskCount || 0,
              willLoseDisplay: 0,
              totalImpacted: totalImpacted,
            },
            impact: {
              willBreak: (ctx.impact?.items || [])
                .filter((i) => i.riskLevel === "high")
                .map((i) => ({ type: i.type, name: i.name })),
              willLoseDisplay: [],
            },
          };
        } else {
          result = { success: false, error: payload.error };
        }
      }

      console.log("Simulation result:", result);

      if (result.success) {
        // Show simulation results in a modal
        showSimulationResults(targetName, changeType, result, description);
      } else {
        showError(
          result.error ||
            "Simulation failed. The API may not support this target type.",
        );
      }
    } catch (err) {
      console.error("Simulation error:", err);
      showError(`Simulation failed: ${err.message}`);
    }

    // Restore the original table if we have cached data
    if (state.currentContext?.impact?.items) {
      renderImpactTable(state.currentContext.impact.items);
    }
  };

  /**
   * Show simulation results in a detailed modal
   */
  function showSimulationResults(targetName, changeType, result, description) {
    const riskColors = {
      CRITICAL: {
        bg: "danger",
        text: "white",
        icon: "bi-exclamation-octagon-fill",
      },
      HIGH: {
        bg: "warning",
        text: "dark",
        icon: "bi-exclamation-triangle-fill",
      },
      MEDIUM: { bg: "info", text: "white", icon: "bi-info-circle-fill" },
      LOW: { bg: "success", text: "white", icon: "bi-check-circle-fill" },
      SAFE: { bg: "success", text: "white", icon: "bi-shield-check" },
    };
    const riskConfig = riskColors[result.riskLevel] || riskColors.MEDIUM;

    // Build breaking changes list
    let breakingHtml = "";
    if (result.impact?.willBreak?.length > 0) {
      breakingHtml = `
        <div class="mb-3">
          <h6 class="text-danger"><i class="bi bi-x-circle-fill me-1"></i>Will Break (${result.impact.willBreak.length})</h6>
          <div style="max-height: 150px; overflow-y: auto;">
            ${result.impact.willBreak
              .slice(0, 15)
              .map(
                (item) =>
                  `<div class="d-flex align-items-center gap-2 py-1 border-bottom">
                <span class="badge bg-danger">${item.type}</span>
                <span>${item.name}</span>
              </div>`,
              )
              .join("")}
            ${result.impact.willBreak.length > 15 ? `<div class="text-muted small py-1">...and ${result.impact.willBreak.length - 15} more</div>` : ""}
          </div>
        </div>
      `;
    }

    // Build lose display list (API returns willLoseData, normalize to willLoseDisplay)
    const willLoseDisplay =
      result.impact?.willLoseDisplay || result.impact?.willLoseData || [];
    let loseDisplayHtml = "";
    if (willLoseDisplay.length > 0) {
      loseDisplayHtml = `
        <div class="mb-3">
          <h6 class="text-warning"><i class="bi bi-eye-slash me-1"></i>Will Lose Display (${willLoseDisplay.length})</h6>
          <div style="max-height: 150px; overflow-y: auto;">
            ${willLoseDisplay
              .slice(0, 10)
              .map(
                (item) =>
                  `<div class="d-flex align-items-center gap-2 py-1 border-bottom">
                <span class="badge bg-warning text-dark">${item.type}</span>
                <span>${item.name}</span>
              </div>`,
              )
              .join("")}
            ${willLoseDisplay.length > 10 ? `<div class="text-muted small py-1">...and ${willLoseDisplay.length - 10} more</div>` : ""}
          </div>
        </div>
      `;
    }

    const modal = document.createElement("div");
    modal.id = "simulationResultsModal";
    modal.style.cssText = `
      position: fixed; top: 0; left: 0; width: 100vw; height: 100vh;
      background: rgba(0,0,0,0.7); z-index: 10000;
      display: flex; align-items: center; justify-content: center;
    `;

    modal.innerHTML = `
      <div style="background: white; border-radius: 16px; width: 90%; max-width: 700px; max-height: 85vh; overflow: hidden; box-shadow: 0 25px 50px rgba(0,0,0,0.3);">
        <div style="padding: 20px 24px; background: linear-gradient(135deg, #${changeType === "delete" ? "dc2626" : changeType === "rename" ? "f59e0b" : "4f46e5"}, #${changeType === "delete" ? "b91c1c" : changeType === "rename" ? "d97706" : "7c3aed"}); color: white;">
          <div style="display: flex; justify-content: space-between; align-items: center;">
            <h4 style="margin: 0;"><i class="bi bi-play-circle me-2"></i>Simulation Results: ${changeType.toUpperCase()}</h4>
            <button onclick="document.getElementById('simulationResultsModal').remove()" style="background: rgba(255,255,255,0.2); border: none; color: white; width: 32px; height: 32px; border-radius: 8px; cursor: pointer; font-size: 1.2rem;">&times;</button>
          </div>
          <p style="margin: 8px 0 0; opacity: 0.9; font-size: 0.9rem;">Target: <strong>${targetName}</strong></p>
        </div>

        <div style="padding: 24px; overflow-y: auto; max-height: calc(85vh - 160px);">
          <!-- Risk Level Banner -->
          <div class="alert alert-${riskConfig.bg} text-${riskConfig.text} d-flex align-items-start gap-3 mb-4">
            <i class="bi ${riskConfig.icon} fs-2"></i>
            <div>
              <h5 class="mb-1">Risk Level: ${result.riskLevel}</h5>
              <p class="mb-0">${result.recommendation || "Review the impact carefully before proceeding."}</p>
            </div>
          </div>

          <!-- Summary Stats -->
          <div class="row g-3 mb-4">
            <div class="col-4">
              <div class="text-center p-3 rounded" style="background: #fef2f2;">
                <h3 class="text-danger mb-1">${result.summary?.willBreak || 0}</h3>
                <small class="text-muted">Will Break</small>
              </div>
            </div>
            <div class="col-4">
              <div class="text-center p-3 rounded" style="background: #fffbeb;">
                <h3 class="text-warning mb-1">${result.summary?.willLoseDisplay || 0}</h3>
                <small class="text-muted">Lose Display</small>
              </div>
            </div>
            <div class="col-4">
              <div class="text-center p-3 rounded" style="background: #f0f9ff;">
                <h3 class="text-primary mb-1">${result.summary?.totalImpacted || 0}</h3>
                <small class="text-muted">Total Impacted</small>
              </div>
            </div>
          </div>

          ${description ? `<div class="alert alert-light mb-3"><strong>Change Description:</strong> ${description}</div>` : ""}

          ${breakingHtml}
          ${loseDisplayHtml}

          <!-- Action Buttons -->
          <div class="d-flex gap-2 mt-4 pt-3 border-top">
            <button onclick="document.getElementById('simulationResultsModal').remove()" class="btn btn-secondary flex-grow-1">
              <i class="bi bi-x me-1"></i>Close
            </button>
            <button onclick="exportSimulationReport('${targetName}', '${changeType}')" class="btn btn-outline-primary">
              <i class="bi bi-download me-1"></i>Export Report
            </button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modal);

    // Store results for export
    window.lastSimulationResult = {
      targetName,
      changeType,
      result,
      description,
    };

    // Close on background click
    modal.addEventListener("click", (e) => {
      if (e.target === modal) modal.remove();
    });

    // Close on Escape
    const escHandler = (e) => {
      if (e.key === "Escape") {
        modal.remove();
        document.removeEventListener("keydown", escHandler);
      }
    };
    document.addEventListener("keydown", escHandler);
  }

  // Export simulation report
  window.exportSimulationReport = function (targetName, changeType) {
    const sim = window.lastSimulationResult;
    if (!sim) return;

    const html = `
<!DOCTYPE html>
<html>
<head>
  <title>Simulation Report - ${changeType.toUpperCase()} ${targetName}</title>
  <style>
    body { font-family: -apple-system, sans-serif; max-width: 800px; margin: 0 auto; padding: 40px; }
    h1 { color: #dc2626; border-bottom: 2px solid #dc2626; padding-bottom: 10px; }
    .risk-banner { padding: 20px; border-radius: 8px; margin: 20px 0; }
    .risk-CRITICAL, .risk-HIGH { background: #fef2f2; border-left: 4px solid #dc2626; }
    .risk-MEDIUM { background: #fffbeb; border-left: 4px solid #f59e0b; }
    .risk-LOW, .risk-SAFE { background: #f0fdf4; border-left: 4px solid #22c55e; }
    .stats { display: flex; gap: 20px; margin: 20px 0; }
    .stat { flex: 1; text-align: center; padding: 20px; background: #f9fafb; border-radius: 8px; }
    .stat h3 { margin: 0; font-size: 2rem; }
    .breaking { color: #dc2626; }
    .losing { color: #f59e0b; }
    ul { padding-left: 20px; }
    li { margin: 5px 0; }
    .footer { margin-top: 40px; padding-top: 20px; border-top: 1px solid #e5e7eb; color: #9ca3af; font-size: 0.85rem; }
  </style>
</head>
<body>
  <h1>Simulation Report: ${changeType.toUpperCase()}</h1>
  <p><strong>Target:</strong> ${targetName}<br>
  <strong>Generated:</strong> ${new Date().toLocaleString()}</p>

  <div class="risk-banner risk-${sim.result.riskLevel}">
    <h3>Risk Level: ${sim.result.riskLevel}</h3>
    <p>${sim.result.recommendation || ""}</p>
  </div>

  <div class="stats">
    <div class="stat"><h3 class="breaking">${sim.result.summary?.willBreak || 0}</h3><p>Will Break</p></div>
    <div class="stat"><h3 class="losing">${sim.result.summary?.willLoseDisplay || 0}</h3><p>Lose Display</p></div>
    <div class="stat"><h3>${sim.result.summary?.totalImpacted || 0}</h3><p>Total Impacted</p></div>
  </div>

  ${
    sim.result.impact?.willBreak?.length
      ? `
  <h3 class="breaking">Breaking Changes</h3>
  <ul>${sim.result.impact.willBreak.map((i) => `<li><strong>${i.type}:</strong> ${i.name}</li>`).join("")}</ul>
  `
      : ""
  }

  ${
    (sim.result.impact?.willLoseDisplay || sim.result.impact?.willLoseData)
      ?.length
      ? `
  <h3 class="losing">Will Lose Display</h3>
  <ul>${(sim.result.impact.willLoseDisplay || sim.result.impact.willLoseData).map((i) => `<li><strong>${i.type}:</strong> ${i.name}</li>`).join("")}</ul>
  `
      : ""
  }

  <div class="footer">Generated by MetaIntelligence Change Analysis</div>
</body>
</html>`;

    const blob = new Blob([html], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `simulation-${changeType}-${targetName.replace(/[^a-z0-9]/gi, "-")}-${Date.now()}.html`;
    link.click();
    URL.revokeObjectURL(url);
  };

  // ============================================================================
  // GRAPH VISUALIZATION (Cytoscape)
  // ============================================================================

  let graphInstance = null;
  let fullScreenGraphInstance = null;
  let lastGraphData = null;

  const graphTypeColors = {
    Object: "#4299e1",
    Field: "#4a90d9",
    Flow: "#27ae60",
    ApexClass: "#8e44ad",
    ApexTrigger: "#e74c3c",
    Report: "#f39c12",
    ValidationRule: "#e91e63",
    Layout: "#1abc9c",
    Dashboard: "#3498db",
    FlexiPage: "#9b59b6",
    Profile: "#34495e",
    PermissionSet: "#16a085",
  };

  const riskNodeColors = {
    high: "#e74c3c",
    medium: "#f39c12",
    low: "#718096",
  };

  /**
   * Fetch graph data from cache-first endpoint and render
   */
  async function fetchAndRenderObjectGraph(target, depth = 2) {
    // Use targetNodeKey for API calls (includes Object.Field format for fields)
    // Use displayLabel for UI display only
    const targetKey = target.targetNodeKey || target.targetId || target.targetName;
    const displayName = target.displayLabel || target.targetName;
    if (!targetKey || !state.orgId) {
      showGraphMessage("Select a target to view graph");
      return;
    }

    showGraphMessage("Loading graph...");

    try {
      // Use the correct cache-first endpoint with PATH params (not query)
      const isField = target.targetType === "field" || targetKey.includes(".");
      const encodedTarget = encodeURIComponent(targetKey);
      const endpoint = isField
        ? `/api/graph/field-impact-cached/${encodedTarget}`
        : `/api/graph/object-impact-cached/${encodedTarget}`;

      const params = new URLSearchParams({
        orgId: state.orgId,
        depth: depth.toString(),
      });

      const response = await fetch(`${endpoint}?${params.toString()}`);
      const data = await response.json();

      if (data.success && data.cached) {
        // Transform cached data to graph format
        const graphData = transformCachedToGraphFormat(displayName, data);
        lastGraphData = graphData;
        renderImpactGraph(graphData);
        updateGraphStats(
          {
            totalInbound: data.inboundCount || 0,
            totalOutbound: data.outboundCount || 0,
          },
          depth,
        );

        // Update summary cards
        if (elements.summaryCards.totalImpacted) {
          elements.summaryCards.totalImpacted.textContent =
            data.inboundCount || 0;
        }
        if (elements.summaryCards.blastRadius) {
          const blastScore = Math.min(
            100,
            Math.round((data.inboundCount || 0) / 10),
          );
          elements.summaryCards.blastRadius.textContent = `${blastScore}%`;
        }
        if (elements.summaryCards.highRisk) {
          const highRisk = (data.topDependents || []).filter(
            (d) =>
              d.type === "ApexTrigger" ||
              d.type === "ApexClass" ||
              d.edgeType === "TRIGGERS_ON",
          ).length;
          elements.summaryCards.highRisk.textContent = highRisk;
        }

        // Render top dependents from cache in the impact table
        const cacheItems = (data.topDependents || []).map((d) => ({
          type: d.type || "Unknown",
          name: d.name || "Unknown",
          relationship: d.refType || d.edgeType || "UNKNOWN",
          risk:
            d.type === "ApexTrigger" || d.type === "ApexClass"
              ? "high"
              : d.type === "Flow" || d.type === "ValidationRule"
                ? "medium"
                : "low",
          action: "Review",
        }));
        renderImpactTable(cacheItems);

        // Update recommendations count
        if (elements.summaryCards.recommendations) {
          elements.summaryCards.recommendations.textContent = cacheItems.length;
        }

        renderWorkflowSteps("review-results");
      } else if (data.error?.includes("Stats not computed")) {
        showGraphMessage(
          "Graph data not yet computed. Running full analysis...",
        );
        runImpactAnalysis(target, depth);
      } else {
        showGraphMessage(data.error || "Failed to load graph data");
      }
    } catch (error) {
      console.error("Failed to fetch graph data:", error);
      showGraphMessage("Error loading graph data");
    }
  }

  /**
   * Transform cached API data to Cytoscape graph format
   */
  function transformCachedToGraphFormat(centerName, apiData) {
    const nodes = [];
    const edges = [];
    const nodeIds = new Set();

    // Add center node
    const centerId = `center_${centerName}`;
    nodes.push({
      data: {
        id: centerId,
        label: centerName,
        type: centerName?.includes(".") ? "Field" : "Object",
        isCenter: true,
      },
    });
    nodeIds.add(centerId);

    // Add top dependents from cached data
    if (apiData.topDependents?.length > 0) {
      apiData.topDependents.forEach((dep, idx) => {
        const nodeId = `dep_${dep.type}_${dep.name}_${idx}`;
        if (!nodeIds.has(nodeId)) {
          nodes.push({
            data: {
              id: nodeId,
              label: dep.name || "Unknown",
              type: dep.type || "Unknown",
              direction: "inbound",
              depth: 1,
            },
          });
          nodeIds.add(nodeId);
        }
        edges.push({
          data: {
            id: `edge_${nodeId}_${centerId}`,
            source: nodeId,
            target: centerId,
            edgeType: dep.edgeType || "REFERENCES",
          },
        });
      });
    }

    return { nodes, edges };
  }

  /**
   * Transform cluster data to graph format (aggregated nodes)
   */
  function transformClustersToGraphFormat(centerName, clusters) {
    const nodes = [];
    const edges = [];

    // Add center node
    const centerId = `center_${centerName}`;
    nodes.push({
      data: {
        id: centerId,
        label: centerName,
        type: centerName?.includes(".") ? "Field" : "Object",
        isCenter: true,
      },
    });

    // Add inbound cluster nodes
    (clusters.inbound || []).forEach((cluster) => {
      const nodeId = cluster.id || `cluster_in_${cluster.type}`;
      nodes.push({
        data: {
          id: nodeId,
          label: `${getTypeDisplayName(cluster.type)} (${cluster.count})`,
          type: cluster.type,
          direction: "inbound",
          count: cluster.count,
          risk: cluster.risk,
          isCluster: true,
        },
      });
      edges.push({
        data: {
          id: `edge_${nodeId}_${centerId}`,
          source: nodeId,
          target: centerId,
          edgeType: Object.keys(cluster.byRefType || {})[0] || "USES",
        },
      });
    });

    // Add outbound cluster nodes
    (clusters.outbound || []).forEach((cluster) => {
      const nodeId = cluster.id || `cluster_out_${cluster.type}`;
      nodes.push({
        data: {
          id: nodeId,
          label: `${getTypeDisplayName(cluster.type)} (${cluster.count})`,
          type: cluster.type,
          direction: "outbound",
          count: cluster.count,
          risk: cluster.risk,
          isCluster: true,
        },
      });
      edges.push({
        data: {
          id: `edge_${centerId}_${nodeId}`,
          source: centerId,
          target: nodeId,
          edgeType: Object.keys(cluster.byRefType || {})[0] || "USES",
        },
      });
    });

    return { nodes, edges };
  }

  /**
   * Render Cytoscape graph
   */
  function renderImpactGraph(graphData, containerId = "impactGraphContainer") {
    const container = document.getElementById(containerId);
    if (!container || typeof cytoscape === "undefined") {
      console.warn("Cytoscape not loaded or container not found");
      return;
    }

    // Show graph section
    const section = document.getElementById("graphViewSection");
    if (section) {
      section.classList.remove("d-none");
    }

    // Destroy existing instance
    if (containerId === "impactGraphContainer" && graphInstance) {
      graphInstance.destroy();
    } else if (
      containerId === "fullScreenGraphContainer" &&
      fullScreenGraphInstance
    ) {
      fullScreenGraphInstance.destroy();
    }

    // Clear container before creating Cytoscape
    container.innerHTML = "";

    // Create Cytoscape instance
    const cy = cytoscape({
      container,
      elements: [...graphData.nodes, ...graphData.edges],
      style: [
        {
          selector: "node",
          style: {
            "background-color": (ele) => {
              if (ele.data("isCluster")) {
                return (
                  riskNodeColors[ele.data("risk")] ||
                  graphTypeColors[ele.data("type")] ||
                  "#718096"
                );
              }
              return graphTypeColors[ele.data("type")] || "#718096";
            },
            label: "data(label)",
            color: "#ffffff",
            "text-valign": "bottom",
            "text-halign": "center",
            "font-size": (ele) => (ele.data("isCluster") ? "11px" : "10px"),
            "font-weight": (ele) => (ele.data("isCluster") ? "bold" : "normal"),
            "text-margin-y": "5px",
            width: (ele) => {
              if (ele.data("isCenter")) return 60;
              if (ele.data("isCluster")) return 45;
              return 30;
            },
            height: (ele) => {
              if (ele.data("isCenter")) return 60;
              if (ele.data("isCluster")) return 45;
              return 30;
            },
            "border-width": (ele) => {
              if (ele.data("isCenter")) return 4;
              if (ele.data("isCluster") && ele.data("risk") === "high")
                return 3;
              return 0;
            },
            "border-color": (ele) => {
              if (ele.data("isCenter")) return "#ffffff";
              if (ele.data("risk") === "high") return "#c0392b";
              return "#ffffff";
            },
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
            opacity: 0.7,
          },
        },
        {
          selector: "node:selected",
          style: {
            "border-width": 3,
            "border-color": "#667eea",
          },
        },
      ],
      layout: {
        name: "concentric",
        concentric: (node) => (node.data("isCenter") ? 2 : 1),
        levelWidth: () => 1,
        minNodeSpacing: 50,
      },
    });

    // Store instance
    if (containerId === "impactGraphContainer") {
      graphInstance = cy;
    } else {
      fullScreenGraphInstance = cy;
    }

    // Update node count
    const countEl = document.getElementById("graphNodeCount");
    if (countEl) {
      countEl.textContent = `${graphData.nodes.length} nodes`;
    }

    cy.fit();
  }

  /**
   * Update graph statistics display
   */
  function updateGraphStats(stats, depth) {
    const inEl = document.getElementById("graphInboundCount");
    const outEl = document.getElementById("graphOutboundCount");
    const depthEl = document.getElementById("graphDepth");

    if (inEl) inEl.textContent = stats.totalInbound || 0;
    if (outEl) outEl.textContent = stats.totalOutbound || 0;
    if (depthEl) depthEl.textContent = depth || 2;
  }

  /**
   * Show message in graph container
   */
  function showGraphMessage(message) {
    const section = document.getElementById("graphViewSection");
    const container = document.getElementById("impactGraphContainer");
    if (section && container) {
      section.classList.remove("d-none");
      container.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;height:100%;color:#888;">${message}</div>`;
    }
  }

  /**
   * Open fullscreen graph modal
   */
  function openFullScreenGraph() {
    if (!lastGraphData) {
      alert("No graph data available. Run analysis first.");
      return;
    }

    const modal = new bootstrap.Modal(
      document.getElementById("fullScreenGraphModal"),
    );
    modal.show();

    // Render in fullscreen container after modal is shown
    setTimeout(() => {
      renderImpactGraph(lastGraphData, "fullScreenGraphContainer");
    }, 200);
  }

  // ============================================================================
  // REF TYPE FILTERS
  // ============================================================================

  /**
   * Wire up refType filter button click handlers
   */
  function wireRefTypeFilters() {
    const filterContainer = document.getElementById("refTypeFilters");
    if (!filterContainer) return;

    filterContainer.querySelectorAll(".reftype-filter").forEach((btn) => {
      btn.addEventListener("click", () => {
        // Update active state
        filterContainer
          .querySelectorAll(".reftype-filter")
          .forEach((b) => b.classList.remove("active"));
        btn.classList.add("active");

        // Store active filter
        state.activeRefTypeFilter = btn.dataset.reftype;

        // Re-render with filter applied
        if (state.cachedClusters) {
          const filteredClusters = applyRefTypeFilter(
            state.cachedClusters,
            state.activeRefTypeFilter,
          );
          const tbody = document.getElementById("impactTableBody");
          if (tbody) {
            renderClusterTreeView(tbody, filteredClusters);
          }
        }
      });
    });
  }

  /**
   * Apply refType filter to clusters
   */
  function applyRefTypeFilter(clusters, refTypeFilter) {
    if (refTypeFilter === "ALL") {
      return clusters;
    }

    const filterClusterArray = (clusterArray) => {
      return clusterArray
        .map((cluster) => {
          const hasMatch =
            cluster.byRefType && cluster.byRefType[refTypeFilter];
          if (!hasMatch) return null;

          const filteredItems = (cluster.topItems || []).filter((item) => {
            const itemRefType = item.refType || "USES";
            return itemRefType === refTypeFilter;
          });

          return {
            ...cluster,
            count: cluster.byRefType[refTypeFilter] || 0,
            topItems: filteredItems,
            byRefType: { [refTypeFilter]: cluster.byRefType[refTypeFilter] },
          };
        })
        .filter(Boolean);
    };

    return {
      inbound: filterClusterArray(clusters.inbound || []),
      outbound: filterClusterArray(clusters.outbound || []),
    };
  }

  /**
   * Render cluster-based tree view with phase badges and intent-based risk
   */
  function renderClusterTreeView(tbody, clusters) {
    const typeIcons = {
      Flow: "bi-diagram-3",
      ApexTrigger: "bi-lightning",
      ApexClass: "bi-code-square",
      Layout: "bi-layout-text-window",
      Report: "bi-file-earmark-bar-graph",
      ValidationRule: "bi-shield-check",
      Field: "bi-input-cursor-text",
      Object: "bi-table",
      Profile: "bi-person-badge",
      PermissionSet: "bi-key",
      Dashboard: "bi-speedometer2",
      FlexiPage: "bi-window",
      FieldSet: "bi-collection",
      ListView: "bi-list-ul",
    };

    const riskColors = {
      high: "danger",
      critical: "danger",
      medium: "warning",
      low: "secondary",
    };
    const intent = state.changeIntent || "all";
    const intentConfig = CHANGE_INTENT_CONFIG[intent];

    // Helper to render phase badge
    const renderPhaseBadge = (type, refType) => {
      const phase = detectExecutionPhase(type, refType);
      const phaseConfig = EXECUTION_PHASES[phase] || EXECUTION_PHASES.unknown;
      return `<span class="phase-badge ${phaseConfig.cssClass}" title="${phaseConfig.description}">
        <i class="bi ${phaseConfig.icon}"></i>${phaseConfig.label}
      </span>`;
    };

    // Helper to render risk with intent context
    const renderRiskWithIntent = (type, refType, baseRisk) => {
      if (intent === "VIEW_ONLY_DISABLED") {
        return `<span class="badge bg-${riskColors[baseRisk] || "secondary"}">${(baseRisk || "low").toUpperCase()}</span>`;
      }

      const classification = getImpactClassification(type, refType, intent);
      const reason = generateRiskReason(type, refType, intent);

      let badgeHtml = "";
      if (classification === "will-break") {
        badgeHtml = `<span class="break-indicator will-break"><i class="bi bi-x-circle-fill me-1"></i>BREAKS</span>`;
      } else if (classification === "will-degrade") {
        badgeHtml = `<span class="break-indicator will-degrade"><i class="bi bi-exclamation-triangle-fill me-1"></i>DEGRADES</span>`;
      } else {
        badgeHtml = `<span class="break-indicator safe"><i class="bi bi-check-circle-fill me-1"></i>SAFE</span>`;
      }

      if (reason) {
        badgeHtml += `<div class="risk-reason risk-${classification === "will-break" ? "critical" : classification === "will-degrade" ? "high" : ""}">${reason}</div>`;
      }

      return badgeHtml;
    };

    // Helper to get row class based on intent
    const getRowClass = (type, refType) => {
      if (intent === "VIEW_ONLY_DISABLED") return "";
      const classification = getImpactClassification(type, refType, intent);
      return classification;
    };

    let html = "";
    let totalItems = 0;
    let willBreakCount = 0;
    let willDegradeCount = 0;

    // Render inbound clusters
    if (clusters.inbound?.length) {
      html += `<tr class="table-primary"><td colspan="5"><strong><i class="bi bi-arrow-down-left me-2"></i>REFERENCED BY</strong> (components that reference this target)</td></tr>`;

      // Sort by risk, then by intent impact if active
      const sortedInbound = [...clusters.inbound].sort((a, b) => {
        if (intent !== "VIEW_ONLY_DISABLED") {
          // Sort by breaking impact first
          const aBreaking = intentConfig?.breakingRefTypes?.some(
            (rt) => a.byRefType?.[rt],
          )
            ? 0
            : 1;
          const bBreaking = intentConfig?.breakingRefTypes?.some(
            (rt) => b.byRefType?.[rt],
          )
            ? 0
            : 1;
          if (aBreaking !== bBreaking) return aBreaking - bBreaking;
        }
        const riskOrder = { high: 0, medium: 1, low: 2 };
        if (riskOrder[a.risk] !== riskOrder[b.risk])
          return riskOrder[a.risk] - riskOrder[b.risk];
        return b.count - a.count;
      });

      sortedInbound.forEach((cluster) => {
        const icon = typeIcons[cluster.type] || "bi-file-earmark";
        const groupId = `cluster_${cluster.direction}_${cluster.type}`.replace(
          /[^a-z0-9_]/gi,
          "_",
        );
        totalItems += cluster.count;

        // Calculate cluster-level breaking indicator
        let clusterBreakingCount = 0;
        if (intent !== "VIEW_ONLY_DISABLED" && cluster.byRefType) {
          Object.entries(cluster.byRefType).forEach(([rt, count]) => {
            if (intentConfig?.breakingRefTypes?.includes(rt))
              clusterBreakingCount += count;
          });
        }
        // Add to total break count (use cluster aggregate, not topItems which may be limited)
        willBreakCount += clusterBreakingCount;

        const clusterBreakIndicator =
          intent !== "VIEW_ONLY_DISABLED" && clusterBreakingCount > 0
            ? `<span class="break-indicator will-break ms-2">${clusterBreakingCount} BREAK</span>`
            : "";

        html += `
          <tr class="group-header" data-group="${groupId}" style="cursor: pointer;">
            <td colspan="5">
              <div class="d-flex align-items-center justify-content-between">
                <div class="d-flex align-items-center gap-2">
                  <i class="bi bi-chevron-right group-toggle" data-group="${groupId}"></i>
                  <i class="bi ${icon} text-primary"></i>
                  <strong>${getTypeDisplayName(cluster.type)}</strong>
                  <span class="badge bg-primary">${cluster.count}</span>
                  <span class="badge bg-${riskColors[cluster.risk] || "secondary"}">${cluster.risk?.toUpperCase() || "LOW"}</span>
                  ${clusterBreakIndicator}
                </div>
                <div class="d-flex gap-1 flex-wrap">
                  ${formatRefTypes(cluster.byRefType)}
                </div>
              </div>
            </td>
          </tr>
        `;

        if (cluster.topItems?.length) {
          cluster.topItems.forEach((item) => {
            const refType = item.refType || "USES";
            const rowClass = getRowClass(cluster.type, refType);
            const classification = getImpactClassification(
              cluster.type,
              refType,
              intent,
            );
            if (classification === "will-break") willBreakCount++;
            if (classification === "will-degrade") willDegradeCount++;

            // Only show phase badge if we can determine a meaningful phase
            const phase = detectExecutionPhase(cluster.type, refType);
            const phaseHtml = phase !== "unknown" ? `<br>${renderPhaseBadge(cluster.type, refType)}` : "";

            html += `
              <tr class="group-item ${rowClass}" data-group="${groupId}" style="display: none;">
                <td class="ps-4"><i class="bi ${icon} me-1 text-muted"></i>${getTypeDisplayName(cluster.type)}</td>
                <td><strong>${item.name || item.id?.split("/").pop() || "-"}</strong></td>
                <td><span class="badge ${getRefTypeBadgeClass(refType, null)}">${refType}</span></td>
                <td><span class="text-muted small">Review for impact</span>${phaseHtml}</td>
                <td>${renderRiskWithIntent(cluster.type, refType, cluster.risk)}</td>
              </tr>
            `;
          });
          if (cluster.count > cluster.topItems.length) {
            const remaining = cluster.count - cluster.topItems.length;
            html += `
              <tr class="group-item group-more-row" data-group="${groupId}" data-type="${cluster.type}" data-direction="inbound" style="display: none; cursor: pointer;">
                <td colspan="5" class="ps-4 text-primary">
                  <i class="bi bi-plus-circle me-1"></i><strong>Show all ${remaining} more ${getTypeDisplayName(cluster.type)} items</strong>
                </td>
              </tr>
            `;
          }
        }
      });
    }

    // Render outbound clusters
    if (clusters.outbound?.length) {
      html += `<tr class="table-success"><td colspan="5"><strong><i class="bi bi-arrow-up-right me-2"></i>REFERENCES</strong> (components this target references)</td></tr>`;

      const sortedOutbound = [...clusters.outbound].sort((a, b) => {
        const riskOrder = { high: 0, medium: 1, low: 2 };
        if (riskOrder[a.risk] !== riskOrder[b.risk])
          return riskOrder[a.risk] - riskOrder[b.risk];
        return b.count - a.count;
      });

      sortedOutbound.forEach((cluster) => {
        const icon = typeIcons[cluster.type] || "bi-file-earmark";
        const groupId = `cluster_${cluster.direction}_${cluster.type}`.replace(
          /[^a-z0-9_]/gi,
          "_",
        );
        totalItems += cluster.count;

        // Calculate cluster-level breaking count for outbound
        let clusterBreakingCount = 0;
        if (intent !== "VIEW_ONLY_DISABLED" && cluster.byRefType) {
          Object.entries(cluster.byRefType).forEach(([rt, count]) => {
            if (intentConfig?.breakingRefTypes?.includes(rt))
              clusterBreakingCount += count;
          });
        }
        willBreakCount += clusterBreakingCount;

        html += `
          <tr class="group-header" data-group="${groupId}" style="cursor: pointer;">
            <td colspan="5">
              <div class="d-flex align-items-center justify-content-between">
                <div class="d-flex align-items-center gap-2">
                  <i class="bi bi-chevron-right group-toggle" data-group="${groupId}"></i>
                  <i class="bi ${icon} text-success"></i>
                  <strong>${getTypeDisplayName(cluster.type)}</strong>
                  <span class="badge bg-success">${cluster.count}</span>
                  <span class="badge bg-${riskColors[cluster.risk] || "secondary"}">${cluster.risk?.toUpperCase() || "LOW"}</span>
                </div>
                <div class="d-flex gap-1 flex-wrap">
                  ${formatRefTypes(cluster.byRefType)}
                </div>
              </div>
            </td>
          </tr>
        `;

        if (cluster.topItems?.length) {
          cluster.topItems.forEach((item) => {
            const refType = item.refType || "USES";
            const rowClass = getRowClass(cluster.type, refType);
            const classification = getImpactClassification(
              cluster.type,
              refType,
              intent,
            );
            // NOTE: willBreakCount is computed from cluster.byRefType above (not per-item)
            if (classification === "will-degrade") willDegradeCount++;

            // Only show phase badge if we can determine a meaningful phase
            const phase = detectExecutionPhase(cluster.type, refType);
            const phaseHtml = phase !== "unknown" ? `<br>${renderPhaseBadge(cluster.type, refType)}` : "";

            html += `
              <tr class="group-item ${rowClass}" data-group="${groupId}" style="display: none;">
                <td class="ps-4"><i class="bi ${icon} me-1 text-muted"></i>${getTypeDisplayName(cluster.type)}</td>
                <td><strong>${item.name || item.id?.split("/").pop() || "-"}</strong></td>
                <td><span class="badge ${getRefTypeBadgeClass(refType, null)}">${refType}</span></td>
                <td><span class="text-muted small">Target depends on this</span>${phaseHtml}</td>
                <td>${renderRiskWithIntent(cluster.type, refType, cluster.risk)}</td>
              </tr>
            `;
          });
          if (cluster.count > cluster.topItems.length) {
            const remaining = cluster.count - cluster.topItems.length;
            html += `
              <tr class="group-item group-more-row" data-group="${groupId}" data-type="${cluster.type}" data-direction="outbound" style="display: none; cursor: pointer;">
                <td colspan="5" class="ps-4 text-primary">
                  <i class="bi bi-plus-circle me-1"></i><strong>Show all ${remaining} more ${getTypeDisplayName(cluster.type)} items</strong>
                </td>
              </tr>
            `;
          }
        }
      });
    }

    if (!html) {
      html = `<tr><td colspan="5" class="text-center text-muted py-4">No dependencies found</td></tr>`;
    }

    tbody.innerHTML = html;
    wireTreeToggleHandlers(tbody);

    // Update summary with intent context
    const summary = document.getElementById("impactItemsSummary");
    if (summary) {
      const clusterCount =
        (clusters.inbound?.length || 0) + (clusters.outbound?.length || 0);
      if (intent !== "VIEW_ONLY_DISABLED") {
        summary.innerHTML = `${totalItems} items in ${clusterCount} categories | <span class="text-danger fw-bold">${willBreakCount} will break</span>`;
      } else {
        summary.textContent = `${totalItems} items in ${clusterCount} categories`;
      }
    }
  }

  /**
   * Wire up expand/collapse for tree view
   */
  function wireTreeToggleHandlers(tbody) {
    tbody.querySelectorAll(".group-header").forEach((header) => {
      header.addEventListener("click", () => {
        const groupId = header.dataset.group;
        const toggle = header.querySelector(".group-toggle");
        const items = tbody.querySelectorAll(
          `.group-item[data-group="${groupId}"]`,
        );
        const isCollapsed = toggle.classList.contains("bi-chevron-right");

        if (isCollapsed) {
          toggle.classList.remove("bi-chevron-right");
          toggle.classList.add("bi-chevron-down");
          items.forEach((item) => (item.style.display = ""));
        } else {
          toggle.classList.remove("bi-chevron-down");
          toggle.classList.add("bi-chevron-right");
          items.forEach((item) => (item.style.display = "none"));
        }
      });
    });

    // Wire up "Show all X more" rows for drill-down
    tbody.querySelectorAll(".group-more-row").forEach((row) => {
      row.addEventListener("click", (e) => {
        e.stopPropagation(); // Prevent header collapse
        expandAllItemsForCluster(tbody, row);
      });
    });
  }
})();
