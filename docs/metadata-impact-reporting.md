# Metadata Impact Reporting & Quad-Automation Integration

## 1. Purpose
Provide daily + on-demand cause->effect reports for metadata drift, drive one-click remediation (scratch validation, rollbacks, AI runbooks), and surface evidence in console + Slack.

## 2. Data Flow Overview
1. Nightly snapshot (plus micro snapshots from 15-min audit poll) lands in Git/Artifacts.
2. Diff service fingerprints metadata, updates Arango nodes, and recomputes edges for changed components only.
3. Impact scorer queries the graph to calculate blast radius + risk per change.
4. Publisher emits HTML + JSON payloads with links (GH artifact, scratch login, run logs) and action hooks (validate, rollback, runbook).
5. Console tab + Slack card render the report; Remediator consumes action calls to execute runbooks.

```
Snapshot -> Diff & Hash -> Arango Upsert -> Impact Queries -> Risk Scoring -> HTML+JSON Report -> Console/Slack Actions -> OrgAgent Jobs
```

## 3. AQL Helper Library
| Helper | Function | Notes |
|--------|----------|-------|
| `getRecentChanges(orgId, tenantKey, lookbackHours)` | Returns metadata nodes changed within lookback window with hashes & tags. | Seeds scoring loop. |
| `getFieldBlastRadius(fieldId)` | Traverses `USES_FIELD`, `DISPLAYS`, `DRIVES_REPORT`, `RUNS_AS` edges to find Flows, Apex, FlexiPages, Reports, Permissions affected by a field edit. | Limit depth to 2 for speed. |
| `getFlexipageContext(pageName, orgId)` | Returns record types, perm sets, fields, LWCs linked via `DISPLAYS`/`SUBSUMES`. | Drives Dynamic Forms risk lines. |
| `getFlowActivationChain(flowId)` | Walks `ACTIVATES`, `USES_FIELD`, `CALLS_ENDPOINT` to see inbound/outbound dependencies. | Flags integration impact. |
| `getIntegrationSurface(apexId)` | Traverses `CALLS_ENDPOINT` and `EMITS_EVENT` to list Named Credentials, Remote Sites, Platform Events. | Used for Apex risk. |
| `getPermissionBlast(permissionNodeId)` | Finds Flows/LWCs that run-as the permission plus objects/fields it gates. | Helps for perm drift. |
| `getHistoricalFailures(componentId)` | Pulls prior validation failures from `run_logs` collection for weighting. | Used in history penalty. |
| `storeImpactResult(impactDoc)` | Persists computed risk line + references for audit. | Enables drill down. |

> Each helper should accept `{ orgId, tenantKey, componentId, maxDepth, limit }` so the scorer can call them uniformly.

## 4. Risk Scoring Module
```ts
export interface ImpactNode {
  id: string;
  type: 'Field' | 'FlexiPage' | 'Flow' | 'Apex' | 'PermissionSet' | 'NamedCredential' | string;
  name: string;
  orgId: string;
  tenantKey: string;
  changeType: 'added' | 'modified' | 'removed';
  metadataHash: string;
  criticality: 'low' | 'medium' | 'high';
  blastRadius: BlastArtifact[];
  history: ImpactHistoryEntry[];
}

export interface BlastArtifact {
  type: string;
  name: string;
  relation: 'USES_FIELD' | 'DISPLAYS' | 'RUNS_AS' | 'CALLS_ENDPOINT' | 'DRIVES_REPORT' | string;
  importance: 'standard' | 'critical';
}

export interface RiskScore {
  score: number; // 0-10
  severity: 'low' | 'medium' | 'high';
  rationale: string[]; // human sentences
  recommendedActions: RecommendedAction[];
}

export interface RecommendedAction {
  label: string;
  actionType: 'RUN_VALIDATION' | 'OPEN_UIT' | 'DEPLOY_KNOWN_GOOD' | 'OPEN_RUNBOOK';
  payload: dict;
  status?: 'queued' | 'completed' | 'failed';
}

export function scoreImpact(node: ImpactNode): RiskScore {
  const base = BASE_WEIGHTS[node.type] ?? 2;
  const edgeWeight = Math.min(node.blastRadius.length, 5) * 0.5;
  const criticalBump = node.criticality === 'high' ? 2 : node.criticality === 'medium' ? 1 : 0;
  const historyPenalty = node.history.some((h) => h.failed) ? 1 : 0;
  const score = Math.min(10, base + edgeWeight + criticalBump + historyPenalty);
  const severity = score >= 7 ? 'high' : score >= 4 ? 'medium' : 'low';
  const rationale = buildRationale(node, score, severity);
  const recommendedActions = buildActions(node, severity);
  return { score, severity, rationale, recommendedActions };
}
```

`buildActions` should attach concrete hooks, e.g.:
- `RUN_VALIDATION` -> `/api/run` (`actionType: 'VALIDATE_SCRATCH'`, `manifest: ['FlexiPage:Account_Record_Page']`).
- `OPEN_UIT` -> console route `#/uit-lite/packs/Account%20Core` + Slack button.
- `DEPLOY_KNOWN_GOOD` -> `/api/run` (`actionType: 'PROMOTE'`, `bundleRef: 'known-good/flexipages/Account_Record_Page'`).
- `OPEN_RUNBOOK` -> `/api/runbook` with runbook id `dynamic-forms-rollback`.

## 5. Daily Report Templates

### 5.1 JSON Payload (console + Slack)
```json
{
  "snapshotRef": "snap/acme/prod/2025-11-13",
  "generatedAt": "2025-11-14T03:30:12Z",
  "tenantKey": "acme",
  "orgId": "00Dcf000002TDjzEAG",
  "summary": {
    "totalChanges": 12,
    "riskHigh": 2,
    "riskMedium": 5,
    "riskLow": 5
  },
  "items": [
    {
      "id": "Field:Account.Customer_Status__c",
      "title": "Field Account.Customer_Status__c type changed (Text -> Picklist)",
      "impact": [
        "3 Flows",
        "2 Apex classes",
        "1 Report"
      ],
      "riskScore": 8,
      "severity": "high",
      "links": {
        "artifact": "https://github.com/servient/orgagent/releases/tag/snap/acme/prod/2025-11-13",
        "scratchOrg": "https://servient-devhub.my.salesforce.com/secur/frontdoor.jsp?sid=00D...",
        "runLogs": "https://ops.servient.io/runs/abc123"
      },
      "recommendedActions": [
        { "label": "Run Scratch Validate for items A, B (queued)", "actionType": "RUN_VALIDATION", "status": "queued" },
        { "label": "Open UIT-lite pack 'Account Core'", "actionType": "OPEN_UIT", "url": "https://console.servient.io/uit-lite/packs/account-core" },
        { "label": "Deploy Known-Good FlexiPages if validation fails", "actionType": "DEPLOY_KNOWN_GOOD", "bundleRef": "known-good/flexipages/Account_Record_Page" }
      ]
    },
    {
      "id": "FlexiPage:Account_Record_Page",
      "title": "FlexiPage Account_Record_Page modified",
      "impact": [
        "2 Record Types",
        "3 Permission Sets"
      ],
      "riskScore": 5,
      "severity": "medium",
      "links": {
        "artifact": "https://github.com/servient/orgagent/releases/tag/ckpt/acme/prod/2025-11-13T17-40",
        "scratchOrg": "https://servient-devhub.my.salesforce.com/secur/frontdoor.jsp?sid=00D...",
        "runLogs": "https://ops.servient.io/runs/def456"
      },
      "recommendedActions": [
        { "label": "Run Scratch Validate for items A, B (queued)", "actionType": "RUN_VALIDATION", "status": "queued" },
        { "label": "Open UIT-lite pack 'Account Core' (link)", "actionType": "OPEN_UIT", "url": "https://console.servient.io/uit-lite/packs/account-core" },
        { "label": "Deploy Known-Good FlexiPages if validation fails", "actionType": "DEPLOY_KNOWN_GOOD", "bundleRef": "known-good/flexipages/Account_Record_Page" }
      ]
    }
  ],
  "links": {
    "fullReport": "https://console.servient.io/impact/acme/00Dcf000002TDjzEAG/2025-11-13",
    "runLogStream": "wss://ops.servient.io/runs"
  }
}
```

### 5.2 HTML Snippet (console panel / Slack unfurl)
```html
<section class="impact-report">
  <header>
    <h1>Daily Metadata Impact – 13 Nov 2025</h1>
    <p>Tenant: Acme • Org: 00Dcf000002TDjzEAG • Snapshot: snap/acme/prod/2025-11-13</p>
    <ul class="summary">
      <li>Total Changes: <strong>12</strong></li>
      <li>High Risk: <strong>2</strong></li>
      <li>Medium Risk: <strong>5</strong></li>
      <li>Low Risk: <strong>5</strong></li>
    </ul>
  </header>
  <table>
    <thead>
      <tr>
        <th>Item</th>
        <th>Impact</th>
        <th>Risk</th>
        <th>Recommended Actions</th>
        <th>Links</th>
      </tr>
    </thead>
    <tbody>
      <tr class="severity-high">
        <td>
          <strong>Field Account.Customer_Status__c type changed</strong><br/>
          Text -> Picklist • Change Type: Modified
        </td>
        <td>
          3 Flows<br/>
          2 Apex Classes<br/>
          1 Report
        </td>
        <td>
          <span class="risk-score">8 / 10</span><br/>
          <span class="badge">High</span>
        </td>
        <td>
          <button data-action="run-validation" data-payload='{"manifest":["Field:Account.Customer_Status__c"]}'>Run Scratch Validate (queued)</button>
          <button data-action="open-uit" data-url="https://console.servient.io/uit-lite/packs/account-core">Open UIT-lite pack "Account Core"</button>
          <button data-action="deploy-known-good" data-bundle="known-good/flexipages/Account_Record_Page">Deploy Known-Good FlexiPages if validation fails</button>
        </td>
        <td>
          <a href="https://github.com/servient/orgagent/releases/tag/snap/acme/prod/2025-11-13" target="_blank">GH Artifact</a><br/>
          <a href="https://servient-devhub.my.salesforce.com/secur/frontdoor.jsp?sid=00D..." target="_blank">Scratch Org Login</a><br/>
          <a href="https://ops.servient.io/runs/abc123" target="_blank">Run Logs</a>
        </td>
      </tr>
      <tr class="severity-medium">
        <td>
          <strong>FlexiPage Account_Record_Page modified</strong><br/>
          Impacts Dynamic Forms assignments
        </td>
        <td>
          2 Record Types<br/>
          3 Permission Sets
        </td>
        <td>
          <span class="risk-score">5 / 10</span><br/>
          <span class="badge">Medium</span>
        </td>
        <td>
          <button data-action="run-validation" data-payload='{"manifest":["FlexiPage:Account_Record_Page"]}'>Run Scratch Validate (queued)</button>
          <button data-action="open-uit" data-url="https://console.servient.io/uit-lite/packs/account-core">Open UIT-lite pack "Account Core"</button>
          <button data-action="deploy-known-good" data-bundle="known-good/flexipages/Account_Record_Page">Deploy Known-Good FlexiPages if validation fails</button>
        </td>
        <td>
          <a href="https://github.com/servient/orgagent/releases/tag/ckpt/acme/prod/2025-11-13T17-40" target="_blank">GH Artifact</a><br/>
          <a href="https://servient-devhub.my.salesforce.com/secur/frontdoor.jsp?sid=00D..." target="_blank">Scratch Org Login</a><br/>
          <a href="https://ops.servient.io/runs/def456" target="_blank">Run Logs</a>
        </td>
      </tr>
    </tbody>
  </table>
</section>
```

### 5.3 Slack Block Kit (reference)
Use JSON payload `items` to render Block Kit sections with action buttons invoking OrgAgent webhooks (use Slack `interactive_components` to POST to `/api/run`).

## 6. Action Wiring
| Button / Action | Endpoint | Payload |
|-----------------|----------|---------|
| `data-action="run-validation"` | `POST /api/run` | `{ actionType: 'VALIDATE_SCRATCH', tenantKey, orgAlias, manifest, source: 'impact-report' }` |
| `data-action="deploy-known-good"` | `POST /api/run` | `{ actionType: 'PROMOTE', tenantKey, orgAlias, bundleRef, requiresApproval: true }` |
| `data-action="open-uit"` | Console route or Slack deep link | No server call; optional tracking ping |
| `data-action="open-runbook"` | `POST /api/runbook` | `{ runbookId: 'dynamic-forms-rollback', context: {...} }` |

## 7. Operational Cadence
- **Nightly 03:15**: full snapshot -> report generation.
- **Every 15 minutes**: audit poll -> micro snapshot + mini report if risky surfaces changed.
- **Weekly Drill**: auto-enqueue scratch validation for top 1-2 high-risk items (ensures readiness).

## 8. Console Placement
Add "Daily Impact" tab under OrgAgent console showing HTML snippet, filtered by tenant/org. Provide export button (JSON) and Slack share button.

## 9. Next Steps
1. Implement diff/hash worker writing to Arango + Redis.
2. Build helper library + risk scoring module per above signatures.
3. Wire publisher to emit JSON + HTML to console + Slack.
4. Connect buttons to OrgAgent `/api/run` + `/api/runbook` endpoints (Quad-Automation job schema).

## 10. Org-Scoped Anomaly Detection

### 10.1 Signal Intake
- **Ops Platform metrics**: CPU/memory/disk (per container), network spikes, restart counts, failed auth bursts. Each metric already carries the org/tenant tag from the agents.
- **Metadata deltas**: The snapshot diff worker emits changeSetId, orgId, rtifactRefs per run; this becomes the baseline for structural anomalies (new field type, FlexiPage change, etc.).
- **Runtime incidents**: Permission/security alerts, Redis agent detections (cache poisoning, rate limit violations) and Arango agent events (suspect query, isolation breach) are pulled from the existing WebSocket/audit feeds.

All signals flow through the Watcher queue as ANOMALY_SIGNAL jobs with { tenantKey, orgId, signalType, payload, severityHint } so they share scheduling with the rest of the quad-agent.

### 10.2 Org Scheduling & Thresholds
- **Per-org baselines**: store rolling mean/σ for each metric in Redis (org:{orgId}:metrics:<metric>). Nightly job recalculates from Ops Platform data so alerting respects each org’s normal range.
- **Org priority**: reuse the adaptive scheduler logic (same weighting as metadata ingestion) so large/risky orgs get faster anomaly evaluation without starving small tenants.
- **Action dedupe**: job dedupe key includes orgId + signalType + changeSetId to avoid spamming the console if Ops + diff both report the same FlexiPage change.

### 10.3 Scoring
1. **Normalize** signal → impactNode compatible structure (type Anomaly with references to metadata node IDs when available).
2. **Combine** metadata delta score and Ops anomaly severity (weighted 60/40 by default, configurable per org tier).
3. **Emit** recommended actions: scratch validate, runbook, notify.

---

## 11. Affinity Clustering & Top-Edge Detection

### 11.1 Purpose
Highlight hot clusters (fields/pages/flows) within an org that accumulate frequent deltas or anomalies so the Ops team can prioritize testing.

### 11.2 AQL Snippets

**Affinity cluster (shared dependencies)**
`ql
FOR node IN metadata_objects
  FILTER node.orgId == @orgId AND node.snapshotId == @snapshotId
  LET neighbors = (
    FOR v, e IN 1..2 ANY node dependencies
      FILTER v.orgId == @orgId
      RETURN { id: v._id, type: v.metadataType, relation: e.relation }
  )
  FILTER LENGTH(neighbors) > @minDegree
  RETURN {
    node: { id: node._id, name: node.fullName, type: node.metadataType },
    neighbors,
    degree: LENGTH(neighbors)
  }
`

**Top-edge (edge betweenness / high-frequency changes)**
`ql
FOR edge IN dependencies
  FILTER edge.orgId == @orgId
  COLLECT pair = [edge._from, edge._to] WITH COUNT INTO freq
  SORT freq DESC
  LIMIT @limit
  RETURN {
    from: DOCUMENT(edge._from).fullName,
    to: DOCUMENT(edge._to).fullName,
    relation: edge.relation,
    frequency: freq
  }
`

**Anomaly hotspot** (metadata deltas + Ops alerts)
`ql
LET recent = (
  FOR change IN metadata_changes
    FILTER change.orgId == @orgId AND change.timestamp >= @since
    RETURN change.metadataId
)
FOR alert IN ops_anomalies
  FILTER alert.orgId == @orgId AND alert.metadataId IN recent
  COLLECT metadataId = alert.metadataId INTO alerts
  RETURN {
    metadataId,
    name: DOCUMENT(metadataId).fullName,
    alertCount: LENGTH(alerts),
    lastAlert: MAX(alerts[*].alert.timestamp)
  }
`

### 11.3 Surfacing
- Attach affinity data to each risk row (items[].clusterContext) so the console can show “Part of Dynamic Forms cluster (Account core)”.
- Expose GET /api/impact/hotspots?orgId= for deeper drill-down.

---

## 12. Report & Runbook Integration

1. **Daily impact report**: include anomaly rows (	ype: 'ops') alongside metadata rows; risk score becomes the blended score described in §10.
2. **Slack card**: add Ops-specific buttons (Open Ops Dashboard, Tail Logs) when signalType is Ops-driven.
3. **Runbooks**: pass nomalyContext into the AI runbook payload so it can branch (e.g., if Ops signals high CPU + FlexiPage change, run both scratch validate and Ops diagnostics before promote).
4. **Weekly drill**: pick the highest combined anomaly score per org and auto enqueue a scratch validation run, ensuring coverage for multi-org tenants.

These additions keep the model org-scoped while giving the Ops Platform signals equal footing with metadata deltas.
