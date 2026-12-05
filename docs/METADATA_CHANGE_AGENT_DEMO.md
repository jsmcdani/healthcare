# Metadata Change Agent - Demo Talking Points

## The Elevator Pitch (15 seconds)

> "We watch your Salesforce org while you sleep. Every night at 2 AM, we snapshot all metadata, detect what changed, and tell you in the morning - before your users find out the hard way."

---

## The Problem

| Pain Point | What Happens |
|------------|--------------|
| **Surprise changes** | "Who deleted that field? When?" - nobody knows |
| **No audit trail** | Setup Audit Trail is limited, expires, incomplete |
| **Drift between envs** | Sandbox and prod slowly diverge |
| **Change blindness** | Admins make changes, forget to document |
| **Compliance gaps** | Auditors ask "what changed?" - you scramble |

---

## What the Metadata Change Agent Does

### Nightly Pipeline (Runs at 2 AM)

```
┌─────────────────────────────────────────────────────────────┐
│                   NIGHTLY PIPELINE                          │
│                                                             │
│  ┌─────────┐    ┌─────────┐    ┌─────────┐    ┌─────────┐ │
│  │ Snapshot│ -> │  Diff   │ -> │ Classify│ -> │  Alert  │ │
│  │Metadata │    │ Engine  │    │ Changes │    │  Store  │ │
│  └─────────┘    └─────────┘    └─────────┘    └─────────┘ │
│       │              │              │              │       │
│       ▼              ▼              ▼              ▼       │
│   ArangoDB       Compare        AI + Rules      Dashboard  │
│   + Git Repo    Yesterday       Categorize      + History  │
└─────────────────────────────────────────────────────────────┘
```

### What We Capture

| Metadata Type | Examples |
|---------------|----------|
| **Objects & Fields** | New fields, deleted fields, type changes |
| **Flows** | New flows, modified flows, deactivated flows |
| **Apex Code** | Class changes, trigger changes |
| **Validation Rules** | New rules, modified conditions |
| **Permission Changes** | Profile edits, permission set changes |
| **Layouts & Pages** | Lightning page modifications |

### Change Classification

| Type | Meaning | Example |
|------|---------|---------|
| **Added** | New metadata created | New custom field |
| **Modified** | Existing metadata changed | Flow logic updated |
| **Removed** | Metadata deleted | Field removed |
| **Renamed** | API name or label changed | Field relabeled |

---

## Key Features

### 1. Git-Based History
- Every snapshot committed to Git repository
- Full version history with diffs
- Tag per snapshot: `snapshot-{orgId}-{YYYY-MM-DD}`
- Rollback capability to any point in time

### 2. Smart Diff Engine
- Compares current state to previous snapshot
- Detects additions, modifications, deletions
- Field-level granularity (not just object-level)
- Ignores noise (timestamps, system fields)

### 3. Dashboard Timeline
- Visual timeline of all changes
- Filter by date range, object, change type
- Drill down to specific field changes
- Export to CSV for compliance

### 4. Blast Radius Integration
- "This field changed - what uses it?"
- Immediate downstream impact visibility
- Connects to flows, reports, apex that reference the changed metadata

---

## Demo Flow (5 minutes)

### Setup (30 sec)
- "Let me show you what changed in this org since yesterday"

### Show Dashboard (2 min)
- Open Metadata Change Dashboard
- Show timeline of recent changes
- Filter to show just "Modified" items
- Click into a specific change to see details

### Show Git History (1 min)
- "Every change is versioned in Git"
- Show snapshot tags
- Show a diff between two dates

### Show Blast Radius (1 min)
- Pick a changed field
- "Now let's see what this change affects"
- Run blast radius analysis

### Close (30 sec)
- "This runs automatically every night"
- "You come in, check the dashboard, know exactly what changed"

---

## Architecture

```
Salesforce Org
      │
      │ (Metadata API - READ ONLY)
      ▼
┌─────────────────┐
│ MetadataIngest  │ ──► ArangoDB (org_xxx_fields, org_xxx_objects)
│ Service         │
└─────────────────┘
      │
      │ (Nightly at 2 AM)
      ▼
┌─────────────────┐
│ DiffEngine      │ ──► MetadataChange collection
│ Service         │     (additions, modifications, deletions)
└─────────────────┘
      │
      │
      ▼
┌─────────────────┐
│ MetadataImage   │ ──► Git Repository
│ Renderer        │     /snapshots/{orgId}/{date}/
└─────────────────┘
      │
      ▼
┌─────────────────┐
│ Change Tracking │ ──► Dashboard UI
│ Dashboard       │     /metadata-change-dashboard.html
└─────────────────┘
```

---

## Why This Matters

### For Admins
- "I know exactly what changed, even if I didn't do it"
- "I can prove to my manager what was modified"
- "I catch unauthorized changes immediately"

### For Architects
- "I see drift between environments"
- "I track technical debt accumulation over time"
- "I have audit trail for compliance"

### For Managers
- "I know who changed what and when"
- "I have visibility without micromanaging"
- "Compliance audits are easy"

---

## Competitive Advantage

| Feature | OrgAgent | Setup Audit Trail | Third-Party Tools |
|---------|----------|-------------------|-------------------|
| Full metadata diff | ✅ | ❌ (limited types) | Partial |
| Git versioning | ✅ | ❌ | ❌ |
| Field-level changes | ✅ | ❌ | Partial |
| Historical rollback | ✅ | ❌ | ❌ |
| Blast radius integration | ✅ | ❌ | ❌ |
| Runs automatically | ✅ | ✅ | Varies |

---

## Quick Proof Points

- **Snapshot time**: Full org metadata in < 5 minutes
- **Diff detection**: Sub-second comparison
- **History retention**: Unlimited (Git-based)
- **Zero impact**: Read-only, no writes to Salesforce

---

## Objection Handling

**"We have Setup Audit Trail"**
> "Setup Audit Trail shows WHO clicked a button. We show WHAT actually changed in the metadata - every field, every flow, every validation rule. And we keep it forever in Git."

**"How do I know you're not missing changes?"**
> "We snapshot the entire metadata API response. If Salesforce knows about it, we capture it. We diff at the field level, not just object level."

**"What about real-time monitoring?"**
> "We do nightly for comprehensive coverage. Real-time would hammer your API limits. Nightly gives you full picture every morning without API cost."

---

## Call to Action

"Let us run for one week on your sandbox. You'll see exactly what changed each day - things you probably didn't even know were being modified."

---

*Last updated: January 2026*
