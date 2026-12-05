# ReAct Decision Schema for Business Services

## Related Documentation

- [Recipe JSON Contract Architecture](./RECIPE_JSON_CONTRACT_ARCHITECTURE.md) - JSON Schema contracts and function chaining design
- [AI Metadata Analytics Architecture](./AI_METADATA_ANALYTICS_ARCHITECTURE.md) - Overall AI-as-Controller design
- [Session Objective UI](./change-manifests/2026-01-07-session-objective-ui.md) - UI session state management

---

## Goals
- Unify Workflow Transform + Coalesce operations under a reusable ReAct schema that any business service can adopt.
- Ensure UI, orchestration, and BusinessServiceRegistry exchange a consistent JSON contract for decisions, cache state, and telemetry.
- Lay the groundwork for service plug-ins (Label Inspector, Metadata Inspection, etc.) without bespoke orchestration code.

## Terminology
- **Action** – atomic task performed by a service (e.g., nalyze, coalesce, 	ransform).
- **Decision Node** – the JSON block returned to the UI describing the current step and available options.
- **Execution Result** – payload stored back into caches/registry after an action completes.
- **Telemetry** – timeline artifacts (cache strategy badges, durations, etc.).

## Top-Level Schema
`json
{
  "stepId": "coalesce-plan-02",
  "kind": "decision",
  "service": "WorkflowOrchestrationService",
  "action": "coalesce",
  "status": "in_progress",
  "state": {
    "orgId": "00Dxx0000001",
    "cacheKeys": [
      { "service": "WorkflowDiscoveryService", "subKey": "complete-workflow-data" }
    ],
    "inputs": {
      "ruleset": "redis://workflow_aggregated_data:00Dxx0000001"
    }
  },
  "options": [
    {
      "id": "run_coalesce",
      "label": "Coalesce Similar Workflows",
      "requires": ["WorkflowDiscoveryService:complete-workflow-data"],
      "nextAction": "coalesce_execute"
    },
    {
      "id": "inspect_conflicts",
      "label": "Review conflicting triggers",
      "nextAction": "review_conflicts"
    },
    {
      "id": "skip",
      "label": "Skip coalescing for now",
      "nextAction": "complete"
    }
  ],
  "autoPolicy": {
    "ifCacheWarm": "run_coalesce"
  },
  "telemetry": {
    "cacheStrategy": "redis-first",
    "elapsedMs": 1820,
    "serviceCalls": [
      { "service": "WorkflowConversionAnalytics", "method": "coalesceWorkflows", "cacheLevel": "org" }
    ]
  }
}
`

### Required Fields
| Field | Description |
|-------|-------------|
| stepId | Unique identifier for the decision step. |
| kind | decision, execution, or summary. |
| service | Owning service class (WorkflowOrchestrationService, LabelMismatchService, etc.). |
| ction | Action vocabulary entry (see below). |
| status | pending, in_progress, completed, ailed. |
| state | Context required for execution (org, cache keys, inputs). |
| options | Array of next-step choices (empty for terminal nodes). |
| 	elemetry | Timeline metadata rendered in UI badges. |

## Action Vocabulary
| Action | Description | Typical Producer | Cache Dependencies |
|--------|-------------|-------------------|--------------------|
| ingest | Fetch raw metadata (e.g., discovery) | WorkflowDiscoveryService (src/services/WorkflowDiscoveryService.js) | Salesforce APIs / Arango |
| nalyze | Run analytics on cached data | WorkflowConversionAnalytics (src/services/WorkflowConversionAnalytics.js) | WorkflowDiscoveryService:complete-workflow-data |
| plan | Create recommendations/roadmaps | WorkflowConversionAnalytics (src/services/WorkflowConversionAnalytics.js:4333) | Analysis artifacts |
| coalesce | Group workflows for consolidation | WorkflowConversionAnalytics (src/services/WorkflowConversionAnalytics.js:4927) | Discovery + analytics |
| 	ransform | Produce Flow XML or transformed assets | CoalesceTransformService (src/services/WorkflowOrchestrationService.js:4491) | Coalesce results |
| alidate | Run sanity checks / tests | FlowDeploymentService (src/services/FlowDeploymentService.js) | Transform output |
| deploy | Push assets to Salesforce | FlowDeploymentService (src/services/WorkflowOrchestrationService.js:4798) | Validated flows |
| inspect | Examine downstream impact | LabelMismatchService (src/services/LabelMismatchService.js:125), MetadataInspectionsService (src/services/MetadataInspectionService.js:72) | Metadata graph |
| eview | Present findings for user approval | All services | Prior action output |
| document | Persist knowledge / registry updates | All services | Final insights |

## State Block
`json
"state": {
  "orgId": "00Dxx0000001",
  "cacheKeys": [
    { "service": "WorkflowDiscoveryService", "subKey": "complete-workflow-data", "required": true },
    { "service": "WorkflowConversionAnalytics", "subKey": "coalesce-plan", "required": false }
  ],
  "inputs": {
    "ruleset": "redis://workflow_aggregated_data:00Dxx0000001",
    "recommendedGroups": "businessService://WorkflowConversionAnalytics:coalesce-groups"
  },
  "runtime": {
    "attempts": 1,
    "lastUpdated": "2025-10-09T19:01:00.000Z"
  }
}
`
- cacheKeys reference BusinessServiceRegistry entries (service + subKey). |
- inputs may include direct Redis keys, Arango document handles, or inline payloads. |
- untime hosts execution metadata (retries, timestamps).

## Options Array
Each option maps user intent to a follow-up action:
`json
{
  "id": "deploy_coalesced_flows",
  "label": "Deploy Coalesced Flows",
  "requires": ["CoalesceTransformService:coalesced-results"],
  "nextAction": "deploy",
  "confirmation": {
    "message": "Deploy coalesced flows to Salesforce sandbox?",
    "severity": "warning"
  }
}
`
- equires ensures UI disables options until caches are ready.
- 
extAction informs the orchestrator which handler to call.
- Optional confirmation blocks provide UX affordances.

## Execution Result
After an action resolves, orchestration writes a canonical result envelope:
`json
{
  "action": "transform",
  "status": "completed",
  "outputs": {
    "coalescedFlows": [ { "id": "Flow_Coalesced_001", "path": "arango://flows/org_00Dxx/Flow_Coalesced_001" } ],
    "summary": {
      "groupsTransformed": 3,
      "xmlArtifacts": ["s3://.../Flow_Coalesced_001.flow-meta.xml"]
    }
  },
  "cache": {
    "service": "CoalesceTransformService",
    "subKey": "coalesced-results",
    "ttl": 7200
  },
  "telemetry": {
    "elapsedMs": 4520,
    "serviceCalls": [
      { "service": "CoalesceTransformService", "method": "transformCoalescedGroups", "cacheLevel": "org" }
    ],
    "timeline": {
      "title": "Coalesced Flow Transformation",
      "description": "Merged 3 workflow groups into optimized Flows",
      "status": "complete"
    }
  }
}
`
This wrapper makes it trivial to persist results to Redis (BusinessServiceRegistry.cacheServiceMetadata) and pass telemetry to the UI timeline (public/agent-conversation.js:476).

## Service Adapter Contract
Every business service exposes an adapter implementing:
`	s
interface ReactActionHandler {
  action: string; // from vocabulary
  canRun(state: DecisionState): Promise<boolean>;
  run(state: DecisionState): Promise<ExecutionResult>;
  toDecision(result: ExecutionResult): DecisionNode;
}
`
- Workflow Transform/Coalesce adapters will wrap existing logic (src/services/WorkflowOrchestrationService.js:4333, src/services/WorkflowOrchestrationService.js:4491, src/services/WorkflowOrchestrationService.js:4798).
- LabelMismatchService + MetadataInspectionsService return the same shape using their own outputs (src/services/LabelMismatchService.js:125, src/services/MetadataInspectionService.js:72).

## Registry & Cache Conventions
| Service | SubKey | Contents |
|---------|--------|----------|
| WorkflowDiscoveryService | complete-workflow-data | Aggregated rules + indexes (src/api/routes.js:2797) |
| WorkflowConversionAnalytics | coalesce-plan | Coalescing recommendations (src/services/WorkflowConversionAnalytics.js) |
| CoalesceTransformService | coalesced-results | Generated Flow artifacts (src/services/WorkflowOrchestrationService.js:4494) |
| FlowDeploymentService | deployment-status | Results of sandbox deployments |
| LabelMismatchService | latest-analysis | Mismatch + impact data (src/services/LabelMismatchService.js:125) |
| MetadataInspectionsService | latest-inspection | Inspection reports (src/services/MetadataInspectionService.js:72) |

All handlers call BusinessServiceRegistry.cacheServiceMetadata(orgId, serviceType, data, { subKey, ttl, metadata }) after successful execution. isServiceAvailable logic in the UI checks these entries before enabling user actions (public/agent-conversation.js:79, public/workflow-dashboard.html:1099).

## UI Rendering
- public/agent-conversation.js uses populateServiceSelector and isServiceAvailable to gate options (public/agent-conversation.js:63).
- public/workflow-dashboard.html mirrors the pattern via loadAvailableAIServices and populateServiceOptions (public/workflow-dashboard.html:1075).
- Timeline rows consume 	elemetry.timeline to show status, icons, and cache badges (public/agent-conversation.js:441).

## Next Steps
1. Refactor workflow transform/coalesce handlers to emit ExecutionResult envelopes and convert them to DecisionNodes using this schema.
2. Update WorkflowOrchestrationService step engine to delegate to action handlers instead of bespoke switch/case logic (src/services/WorkflowOrchestrationService.js:1885).
3. Extend BusinessServiceRegistry to register additional action subKeys (coalesce-plan, coalesced-results), ensuring /api/services/available lists new capabilities.
4. Once workflow path is stable, apply the same adapter interface to LabelMismatchService and MetadataInspectionsService so the assistant can pivot between services seamlessly.
