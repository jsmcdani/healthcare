# ServOps / OrgAgent - Demo Talking Points

## The Elevator Pitch (30 seconds)

> "We built the **MRI machine for Salesforce orgs**. Just like an MRI reveals what's happening inside the human body without surgery, OrgAgent reveals the hidden complexity, risk, and technical debt inside Salesforce orgs - without touching production. It's the intelligence layer that Salesforce admins and architects have been missing."

---

## The Problem We Solve

### Salesforce Orgs Are Black Boxes

| Pain Point | Reality |
|------------|---------|
| **Hidden Complexity** | Orgs accumulate 10+ years of customizations nobody fully understands |
| **Change Fear** | Admins afraid to modify anything - "if I touch this, what breaks?" |
| **No Historical Context** | "Who changed this field? When? Why?" - nobody knows |
| **Security Blind Spots** | Permission sets, profiles, sharing rules - tangled mess |
| **Technical Debt** | Unused flows, orphaned fields, copy-paste code - growing silently |

### The Cost of Not Knowing

- **Failed deployments** - 40% of Salesforce deployments have issues
- **Security incidents** - Over-permissioned users, data leakage
- **Wasted admin time** - 60% spent on "archaeology" understanding existing config
- **Regression bugs** - Changes break things nobody expected

---

## What OrgAgent Does

### 1. **Metadata Intelligence Graph**
We ingest ALL Salesforce metadata into a graph database:
- Objects, Fields, Flows, Apex, Triggers, Validation Rules
- Permission Sets, Profiles, Sharing Rules
- Relationships and dependencies between everything

> **Demo Point**: "Show me everything connected to the Account object" → instant visualization

### 2. **Change Impact Analysis (Blast Radius)**
Before you change anything, know what breaks:
- Modify a field → see all Flows, Reports, Apex that use it
- Rename an object → see full downstream impact
- Delete a permission → see which users lose access

> **Demo Point**: "What happens if I delete this custom field?" → full blast radius report

### 3. **Nightly Drift Detection**
Automated monitoring catches changes you didn't expect:
- Daily metadata snapshots to Git (full version history)
- Diff engine detects what changed overnight
- AI-powered classification: was this intentional or drift?

> **Demo Point**: Show the Change Tracking dashboard with timeline of changes

### 4. **3-Tier Label Mismatch Analysis** (NEW!)
Fields where API name and label don't match = confusion + bugs:
- **BREAK** (High Risk): `CloseDate__c` labeled "Start Date" - wrong mental model
- **DRIFT** (Medium Risk): `Revenue__c` labeled "Deal Value" - meaning shifted
- **COSMETIC** (Low Risk): `Amt__c` labeled "Amount" - just abbreviation

> **Demo Point**: Run analyzer, show tabbed results by risk tier

### 5. **Technical Debt Scoring**
Quantify the mess:
- Unused fields costing storage
- Orphaned flows nobody runs
- Copy-paste Apex code (coupling analysis)
- Formula field complexity scores

> **Demo Point**: Show tech debt dashboard with remediation recommendations

### 6. **Permission Security Audit (HAVEN Layer)**
Finally understand your security model:
- Who has access to what data?
- Which profiles are over-permissioned?
- Field-level security gaps
- Permission set group analysis

> **Demo Point**: "Show me everyone who can edit the SSN field"

---

## Architecture Highlights

```
┌─────────────────────────────────────────────────────────────┐
│                    OrgAgent Platform                         │
├─────────────────────────────────────────────────────────────┤
│  ┌─────────────┐  ┌─────────────┐  ┌─────────────┐         │
│  │  Salesforce │  │   GitHub    │  │   Claude    │         │
│  │  Metadata   │  │  Snapshots  │  │     AI      │         │
│  │   API       │  │   (Git)     │  │   Analysis  │         │
│  └──────┬──────┘  └──────┬──────┘  └──────┬──────┘         │
│         │                │                │                 │
│         ▼                ▼                ▼                 │
│  ┌─────────────────────────────────────────────────┐       │
│  │           ArangoDB Graph Database                │       │
│  │  • Metadata vertices  • Dependency edges         │       │
│  │  • Permission graph   • Historical snapshots     │       │
│  └─────────────────────────────────────────────────┘       │
│                          │                                  │
│         ┌────────────────┼────────────────┐                │
│         ▼                ▼                ▼                │
│  ┌───────────┐    ┌───────────┐    ┌───────────┐          │
│  │   Diff    │    │   Blast   │    │  Security │          │
│  │  Engine   │    │  Radius   │    │   Audit   │          │
│  └───────────┘    └───────────┘    └───────────┘          │
│                                                             │
│  ┌─────────────────────────────────────────────────┐       │
│  │              Capability UI Gallery               │       │
│  │  Execution Explorer | Change Impact | Tech Debt  │       │
│  │  Label Mismatch | Security Audit | Flow Optimizer│       │
│  └─────────────────────────────────────────────────┘       │
└─────────────────────────────────────────────────────────────┘
```

---

## Competitive Differentiation

| Feature | OrgAgent | Salesforce Optimizer | Clayton/Panaya |
|---------|----------|---------------------|----------------|
| Graph-based dependency analysis | ✅ | ❌ | Partial |
| AI-powered insights (Claude) | ✅ | ❌ | ❌ |
| Git-based version history | ✅ | ❌ | ❌ |
| Real-time blast radius | ✅ | ❌ | Slow batch |
| 3-tier semantic classification | ✅ | ❌ | ❌ |
| Multi-org comparison | ✅ | ❌ | ✅ |
| Self-hosted / data privacy | ✅ | ❌ | ❌ |

---

## Demo Flow (15 minutes)

### Opening (2 min)
- "How many of you have been afraid to change something in Salesforce?"
- "Today I'll show you how to eliminate that fear"

### Act 1: The Graph (3 min)
- Connect to a Salesforce org
- Show the metadata graph visualization
- "Every object, field, flow, apex class - all connected"

### Act 2: Blast Radius (4 min)
- Pick a commonly-used field (e.g., Account.Industry)
- Run impact analysis
- Show all the flows, reports, validation rules that depend on it
- "Now you KNOW before you change"

### Act 3: Change Tracking (3 min)
- Show the nightly pipeline dashboard
- Walk through a detected change
- "This changed at 3am - was it supposed to?"

### Act 4: Label Mismatch (2 min)
- Run the 3-tier analyzer
- Show a BREAK example: "This field is a time bomb"
- "Your automation thinks it's Close Date, users see Start Date"

### Closing (1 min)
- "This is the intelligence layer Salesforce should have built"
- "Questions?"

---

## Key Metrics / Proof Points

- **Ingestion speed**: Full org metadata in < 5 minutes
- **Graph queries**: Sub-second dependency lookups
- **Blast radius**: Complete impact analysis in < 10 seconds
- **AI analysis**: Claude-powered insights with deterministic fallback
- **Nightly pipeline**: Fully automated at 2 AM

---

## Objection Handling

**"We already have Salesforce Optimizer"**
> "Optimizer tells you what's wrong. We tell you what WILL go wrong before you make a change. It's predictive, not reactive."

**"How is this different from DevOps tools?"**
> "DevOps tools help you deploy. We help you understand WHAT to deploy and WHETHER you should. We're pre-DevOps intelligence."

**"Is this safe? Does it modify our org?"**
> "Read-only. We only call describe APIs and metadata reads. Zero writes to your org. Your data never leaves your infrastructure."

**"We have too many orgs to manage"**
> "Multi-org is our sweet spot. Compare configurations across orgs. Find drift between sandbox and production."

---

## Call to Action

1. **POC Offer**: "Connect one sandbox, see results in 30 minutes"
2. **Quick Win**: "We'll find your top 10 technical debt items for free"
3. **ROI Hook**: "How many hours does your team spend on impact analysis before deployments?"

---

## Technical Buzzwords (Use Sparingly)

- Graph database (ArangoDB) for relationship queries
- AI-augmented analysis with Claude (Anthropic)
- Deterministic algorithms with LLM fallback
- GitOps for metadata versioning
- Event-driven architecture
- Multi-tenant SaaS-ready

---

*Last updated: January 2026*
