# UI Edge Data Contracts

Front-end surfaces consume normalized contracts so Builder/Inspector agents can reason about state changes and inspectors can audit payloads consistently. All APIs returning capability data should embed the following envelopes.

## Session Objective Envelope
```jsonc
{
  "capabilityKey": "change-impact",
  "target": { /* TargetDescriptor */ },
  "scope": { /* ScopeContext */ },
  "summary": { /* Capability-specific summary */ },
  "impact": { /* Capability-specific payload */ },
  "timestamp": "ISO string"
}
```

### TargetDescriptor
| Field | Type | Description |
| --- | --- | --- |
| `targetId` | string | Stable identifier (e.g., `field:Account.OwnerId`). |
| `targetType` | string | Normalized metadata type (`field`, `workflow`, `flow`, etc.). |
| `targetName` | string | Canonical name of the target. |
| `objectName` | string \| null | Parent object, if relevant. |
| `displayLabel` | string | Human-friendly label used in the UI. |

### ScopeContext
| Field | Type | Notes |
| --- | --- | --- |
| `snapshotLabel` | string | Human-friendly snapshot identifier. |
| `snapshotId` | string \| null | Optional concrete snapshot reference. |
| `baselineLabel` | string \| null | Label for baseline comparison. |
| `baselineId` | string \| null | Baseline snapshot id. |
| `timeMode` | `Current` \| `Compare` \| `Last N Days` | UI display hint. |
| `filters` | array | Additional scope filters (date range, metadata type, etc.). |

## Capability Definition
Use this contract when listing available capabilities.

| Field | Type | Description |
| --- | --- | --- |
| `capabilityKey` | string | Unique capability identifier. |
| `name` | string | User-facing name. |
| `tagline` | string | One-line summary of the question it answers. |
| `description` | string | Short description. |
| `isCore` | boolean | Whether the capability is first-class in OrgAgent. |
| `badges[]` | string[] | Optional markers (e.g., `beta`). |
| `metrics[]` | array | Optional capability metrics `{ label, value }`. |

## Change Impact Contracts

### ChangeImpactContext
| Field | Type | Description |
| --- | --- | --- |
| `capabilityKey` | string (`change-impact`). |
| `target` | TargetDescriptor. |
| `scope` | ScopeContext. |
| `summary` | ChangeImpactSummary. |
| `impact.items[]` | ImpactItem[] – ranked impacted metadata. |
| `impact.categories[]` | `{ type, count }` buckets derived from metadata types. |
| `blastRadius` | `{ score, factors? }` – output of the blast radius step (optional). |
| `analysis` | Raw LLM insight payload (ClaudeInsightSchema). |
| `migrationPlan` | LLM recommendations (if changeType ≠ `modify`). |
| `timestamp` | ISO string. |

### ChangeImpactSummary
| Field | Type | Notes |
| --- | --- | --- |
| `targetDescription` | string | Short narrative about the target. |
| `keyPoints[]` | string[] | Bullet list of insights. |
| `recommendations[]` | string[] | Next steps or mitigation plan. |
| `stats` | object | `{ totalImpacted, highRiskCount, complianceCount }`. |

### ImpactItem
| Field | Type | Description |
| --- | --- | --- |
| `id` | string | Stable identifier for the impacted component. |
| `type` | string | Normalized metadata type (`workflow`, `flow`, `validation_rule`, etc.). |
| `name` | string | Component name/label. |
| `impactDescription` | string | How this component is affected. |
| `recommendedAction` | string | Suggested mitigation. |
| `riskLevel` | `critical` \| `high` \| `medium` \| `low` \| `info`. |
| `metadata` | object | Raw reference payload (optional, used for drill-in). |

## Graph Exploration Contract
Optional payload for graph views:

| Field | Type | Description |
| --- | --- | --- |
| `nodes[]` | array | `{ id, type, label, severity? }`. |
| `edges[]` | array | `{ from, to, relationshipLabel, severity? }`. |
| `center` | string | Node id anchoring the graph (usually the target). |

## API Summary
| Endpoint | Description |
| --- | --- |
| `GET /api/capabilities/change-impact/targets` | Metadata-search backed typeahead. Returns `{ targets[], meta }`. |
| `POST /api/capabilities/change-impact/analyze` | Executes the `impact-analysis` recipe and returns `ChangeImpactContext`. |
| `GET /api/capabilities/*` | Future capability-specific endpoints should embed the Session Objective envelope defined above. |

These contracts are used by `public/change-impact.html` and exported in `docs/change-manifests/*` for inspector audit trails.
