# OrgAgent: Salesforce Debug Logs → Loki → Derived Graph → LLM Triage

This is a complete, implementation‑ready pack: end‑to‑end architecture, Node.js collector, Arango schema/AQL, Grafana LogQL + alert, the Incident Card contract, and an SVG diagram.

---

## 1) Executive Summary

* Raw logs live in **Loki** for cheap retention, fast search, dashboards, and alerts.
* A parser turns logs into **structured events** and upserts a **derived graph** in ArangoDB for causality and impact analysis.
* Optional **columnar** store handles heavy rollups/trends.
* An **LLM** consumes a compact **Incident Card** + graph path + tiny evidence to produce hypotheses and a minimal fix plan.
* Debug windows are short‑lived and scoped via **TraceFlag**; auto‑cutoffs protect budgets.

---

## 2) Architecture (at a glance)

1. **Trace Control (Tooling API)** → scoped `TraceFlag`, TTL ≤ 30m.
2. **Collector/Normalizer** → download `ApexLog` bodies → normalize to NDJSON; attach labels.
3. **Loki** → raw log storage, LogQL queries, Grafana alerts/dashboards.
4. **Parser/Enricher** → request boundaries, call chains, DML/SOQL/limits/callouts/exceptions.
5. **Arango (Derived Graph)** → components/objects/endpoints/requests/exceptions + edges.
6. **Columnar (Optional)** → p95 CPU, error rates, cost curves over time.
7. **LLM Triage** → Incident Card in, hypotheses/plan out; tool hooks to graph and Loki.

---

## 3) SVG Diagram

Paste into any SVG viewer or Markdown that supports raw SVG.

```svg
<svg width="1140" height="800" viewBox="0 0 1140 800" xmlns="http://www.w3.org/200/svg" font-family="Inter, Arial, sans-serif">
  <defs>
    <style><![CDATA[
      .box{fill:#ffffff;stroke:#222;stroke-width:1.2;rx:10;ry:10}
      .title{font-weight:700;font-size:14px}
      .lbl{font-size:12px}
      .arrow{stroke:#222;stroke-width:1.4;marker-end:url(#arrow)}
      .note{font-size:11px;fill:#333}
    ]]></style>
    <marker id="arrow" markerWidth="10" markerHeight="7" refX="10" refY="3.5" orient="auto">
      <polygon points="0 0, 10 3.5, 0 7" fill="#222"/>
    </marker>
  </defs>

  <!-- 1. Salesforce Org -->
  <rect class="box" x="40" y="60" width="260" height="150"/>
  <text x="60" y="90" class="title">Salesforce Org</text>
  <text x="60" y="115" class="lbl">Tooling API (TraceFlag)</text>
  <text x="60" y="135" class="lbl">Debug Logs (scoped, TTL)</text>

  <!-- 2. Collector / Normalizer -->
  <rect class="box" x="360" y="60" width="240" height="150"/>
  <text x="380" y="90" class="title">Collector / Normalizer</text>
  <text x="380" y="115" class="lbl">NDJSON + Labels</text>
  <text x="380" y="135" class="lbl">Budget guards</text>

  <!-- 3. Loki -->
  <rect class="box" x="700" y="40" width="360" height="190"/>
  <text x="720" y="70" class="title">Loki (Raw Logs)</text>
  <text x="720" y="95" class="lbl">Grafana + Alerts</text>
  <text x="720" y="115" class="lbl">LogQL</text>

  <!-- 4. Parser / Enricher -->
  <rect class="box" x="360" y="270" width="240" height="160"/>
  <text x="380" y="300" class="title">Parser / Enricher</text>
  <text x="380" y="325" class="lbl">Requests/Chains</text>
  <text x="380" y="345" class="lbl">SOQL/DML/Limits</text>

  <!-- 5. Columnar Store -->
  <rect class="box" x="700" y="270" width="360" height="160"/>
  <text x="720" y="300" class="title">Columnar (Optional)</text>
  <text x="720" y="325" class="lbl">p95, trends</text>

  <!-- 6. Derived Graph -->
  <rect class="box" x="40" y="270" width="260" height="220"/>
  <text x="60" y="300" class="title">ArangoDB Graph</text>
  <text x="60" y="325" class="lbl">Nodes: Components, Objects,</text>
  <text x="60" y="345" class="lbl">Endpoints, Requests, Exceptions</text>
  <text x="60" y="365" class="lbl">Edges: INVOCATES, TOUCHES, CALLS_OUT_TO</text>

  <!-- 7. LLM Orchestrator -->
  <rect class="box" x="700" y="520" width="360" height="200"/>
  <text x="720" y="550" class="title">LLM Triage</text>
  <text x="720" y="575" class="lbl">Incident Card</text>
  <text x="720" y="595" class="lbl">Graph Path</text>
  <text x="720" y="615" class="lbl">Evidence</text>

  <!-- 8. Ops Notes -->
  <rect class="box" x="40" y="520" width="560" height="200"/>
  <text x="60" y="550" class="title">Ops Guardrails</text>
  <text x="60" y="575" class="lbl">TTL ≤ 30m, scoped flags</text>
  <text x="60" y="595" class="lbl">PII scrub</text>
  <text x="60" y="615" class="lbl">Loki hot 7–14d</text>

  <!-- Arrows -->
  <line class="arrow" x1="300" y1="135" x2="360" y2="135"/>
  <line class="arrow" x1="600" y1="135" x2="700" y2="135"/>
  <line class="arrow" x1="480" y1="210" x2="480" y2="270"/>
  <line class="arrow" x1="600" y1="350" x2="700" y2="350"/>
  <line class="arrow" x1="300" y1="350" x2="360" y2="350"/>
  <line class="arrow" x1="580" y1="600" x2="700" y2="600"/>
  <path d="M 880 720 C 880 760, 320 760, 320 420" fill="none" class="arrow"/>
  <text x="340" y="748" class="note">Optional: auto‑toggle TraceFlags</text>
</svg>
```

---

## 4) Node.js Collector & Trace Control (OrgAgent‑ready)

**Files**

**`/collector/auth.json`**

```json
{
  "loginUrl": "https://login.salesforce.com",
  "username": "<svc-user@example.com>",
  "password": "<password+token>",
  "clientId": "<connected-app-consumer-key>",
  "clientSecret": "<connected-app-secret>"
}
```

**`/collector/sfdc-client.js`**

```js
import jsforce from "jsforce";
import fs from "fs/promises";

export async function sfdcLogin() {
  const cfg = JSON.parse(await fs.readFile(new URL('./auth.json', import.meta.url)));
  const conn = new jsforce.Connection({ loginUrl: cfg.loginUrl });
  await conn.login(cfg.username, cfg.password);
  return conn;
}

export async function upsertTraceFlag(conn, { userId, apexCodeLevel = 'DEBUG', ttlMinutes = 15 }) {
  const now = new Date();
  const exp = new Date(now.getTime() + ttlMinutes * 60 * 1000);
  const name = 'OrgAgent_DebugLevel';
  let dbg = (await conn.tooling.sobject('DebugLevel').find({ DeveloperName: name }))[0];
  if (!dbg) {
    dbg = await conn.tooling.sobject('DebugLevel').create({
      DeveloperName: name,
      MasterLabel: name,
      ApexCode: apexCodeLevel,
      ApexProfiling: 'INFO'
```
