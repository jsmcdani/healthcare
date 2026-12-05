# Monarch KG Ingestion — Cosmos DB Gremlin Platform Fix

## Status: Design Spec (Partner Platform)

**Date:** 2026-02-10
**Author:** Jeff McD
**Audience:** Elan, Gopal, Engineering
**Platform:** Azure Cosmos DB with Gremlin API

---

## Problem Statement

The current knowledge graph has **3 hardcoded asthma edges**. No cross-entity relationships exist for any other condition. The CDSS needs disease→phenotype→gene→drug relationships from the Monarch KG (~33 biomedical sources), but the current Cosmos DB Gremlin platform has architectural constraints that make bulk biomedical data ingestion difficult.

This spec describes **what must change** in the current platform to support Monarch KG data.

---

## Current Platform Constraints

| Constraint | Impact on Monarch KG |
|-----------|---------------------|
| **Schemaless** — accepts any vertex/edge, no validation | Malformed data silently accepted. Every loader must enforce schema in Python. |
| **Text-based vertex IDs** — `disease-type-2-diabetes` | Must create CUI-based vertices AND link to old text-based ones with `same_as` edges |
| **No typed edge collections** — flat namespace | Cannot enforce `treats` only goes Medication→Disease. Loader must validate every edge. |
| **RU cost model** — every operation costs RUs, 429 throttling | Bulk loads are expensive and slow. 200K vertices at 400 RU/s = 40-110 minutes minimum. |
| **Partition key immutable** — wrong partition = cross-partition forever | Must match existing partition strategy (`medical-condition`, `treatment`, etc.) |
| **No named graphs** — clinical and patient data share one container | Cannot separate Monarch data from guideline data at the database level |
| **Three competing builders** — unknown production state | Monarch loader must NOT conflict with existing data. Upsert only, never overwrite. |
| **Gremlin injection risk** — existing code uses f-strings | Monarch loader MUST use parameterized bindings: `client.submit(query, bindings={})` |
| **Retrieval bypasses graph** — `g.V().hasLabel('Chunk').valueMap()` | Even after loading Monarch edges, the app won't traverse them until retrieval is upgraded |

---

## Required Fixes

### Fix 1: DuckDB Pre-Filtering Layer (Mandatory)

The full Monarch KG has millions of edges. Pushing all of them into Cosmos DB is cost-prohibitive and irrelevant. **DuckDB pre-filtering is not optional — it's required to make this affordable.**

**Download:**
```
monarch-kg.duckdb   (~2-4 GB)  — from data.monarchinitiative.org
mappings_sssom.tsv.gz (small)  — from EBI OLS downloads
```

**Filter to chronic disease subgraph only:**

| Seed Condition | MONDO ID |
|---------------|----------|
| Asthma | MONDO:0004979 |
| Type 2 Diabetes | MONDO:0005148 |
| Hypertension | MONDO:0005044 |
| COPD | MONDO:0005002 |
| Cardiovascular disease | MONDO:0004995 |
| Obesity | MONDO:0011122 |
| Chronic kidney disease | MONDO:0005300 |
| Heart failure | MONDO:0005009 |
| Atrial fibrillation | MONDO:0004981 |
| Peripheral vascular disease | MONDO:0005294 |
| Depression | MONDO:0002050 |
| Anxiety | MONDO:0005618 |

**2-hop extraction:** seed diseases → phenotypes → genes → drugs

**Expected filtered output:** ~50K-200K nodes, ~500K-2M edges (vs millions in full KG)

**Predicate mapping:**

| Monarch Biolink Predicate | Your Edge Type | Direction |
|---------------------------|---------------|-----------|
| `biolink:treats` | `treats` | Medication → Disease |
| `biolink:has_phenotype` | `has_symptom` | Disease → Symptom |
| `biolink:causes` | `triggers` | Trigger → Disease |
| `biolink:contraindicated_for` | `contraindicated_with` | Medication → Disease |
| `biolink:gene_associated_with_condition` | `associated_gene` (NEW) | Gene → Disease |
| `biolink:correlated_with` | `co_occurs_with` | * → * |

**SSSOM merge enriches nodes with:**
- MONDO → ICD-10 codes (→ `icd10` property)
- MONDO → SNOMED codes (→ `snomed_code` property)
- HP → SNOMED codes
- Drug nodes → RxNorm CUIs (→ `rxcui` property)

### Fix 2: Python Schema Enforcement (Mandatory)

Since Cosmos DB validates nothing, the loader must enforce every constraint:

```
BEFORE every vertex upsert:
  - Validate vertex ID format matches "{type}-{identifier}"
  - Validate required properties exist (name, category, at least one code)
  - Validate partition key matches allowed values
  - Validate vertex type is in allowed set

BEFORE every edge upsert:
  - Validate source vertex exists
  - Validate target vertex exists
  - Validate edge type is allowed between source/target types
    (e.g., "treats" only from Medication to Disease)
  - Validate required edge properties (source="monarch-kg", etc.)
```

This is pure application logic. The database provides zero help.

### Fix 3: RU-Aware Batch Loader (Mandatory)

**At 400 RU/s (minimum provisioned):**

| Data Volume | Estimated Time | Estimated Cost |
|------------|---------------|----------------|
| 50K vertices | 10-28 min | ~$0.10 |
| 200K vertices | 40-110 min | ~$0.40 |
| 500K edges | 1.7-4.6 hrs | ~$1.00 |
| 2M edges | 7-18 hrs | ~$4.00 |

**Mitigation strategies (all required):**

1. **Batch with exponential backoff** — insert in bursts of 10, pause on 429 responses, back off exponentially
2. **Partition-key ordering** — group upserts by partition key to minimize cross-partition overhead
3. **Temporary RU scale-up** — scale to 4000 RU/s during bulk load (~$0.50/hour), scale back after. Reduces 18-hour load to ~2 hours.
4. **Vertex-first, edges-second** — all vertices must exist before any edge references them
5. **Off-peak loading** — run during low-traffic hours to avoid contention with app queries

**Loader must track:**
- Vertices inserted / failed / skipped (already exists)
- Edges inserted / failed / skipped
- Total RU consumed
- 429 responses received
- Elapsed time

### Fix 4: CUI-Based ID Migration (Recommended)

Current graph uses text-based IDs: `disease-type-2-diabetes`
Monarch data uses ontology IDs: `MONDO:0005148`

**The loader must:**
1. Create new CUI-based vertices: `disease-MONDO-0005148`
2. Check if a text-based vertex exists for the same concept
3. If so, create a `same_as` edge: `disease-MONDO-0005148` ←same_as→ `disease-type-2-diabetes`
4. This enables gradual migration without breaking the current app

### Fix 5: Parameterized Gremlin (Mandatory — Security)

All existing graph builders use f-string interpolation:
```python
# CURRENT — vulnerable to Gremlin injection
query = f"g.addV('{label}').property('name', '{name}')"
```

**Monarch loader MUST use parameterized bindings:**
```python
# REQUIRED — safe from injection
query = "g.addV(label).property('name', name)"
bindings = {"label": label, "name": name}
client.submit(query, bindings=bindings)
```

This is a security fix, not a nice-to-have. Biomedical entity names contain special characters (quotes, parentheses, brackets) that will break f-string queries.

### Fix 6: Retrieval Query Upgrade (Required for Data to Be Useful)

Loading Monarch data is pointless if the app never traverses it. Current retrieval:
```gremlin
g.V().hasLabel('Chunk').valueMap()  -- ignores the graph entirely
```

**Must add graph traversal queries:**
```gremlin
-- "What treats asthma?"
g.V('disease-MONDO-0004979').in('treats').valueMap()

-- "What symptoms does diabetes cause?"
g.V('disease-MONDO-0005148').out('has_symptom').valueMap()

-- "What genes are associated with hypertension?"
g.V('disease-MONDO-0005044').in('associated_gene').valueMap()

-- "What drugs are contraindicated with this condition?"
g.V('disease-MONDO-0005148').in('contraindicated_with').valueMap()
```

Without this fix, the Monarch data sits in the graph unused.

### Fix 7: Gene Vertex Type (New)

Monarch KG includes gene-disease associations. The current schema has no `Gene` vertex type.

**Add to schema:**
- Label: `Gene`
- Partition key category: `biomarker` (or new `genetic` category)
- Properties: `name`, `symbol`, `hgnc_id`, `ensembl_id`
- Edge type: `associated_gene` (Gene → Disease)

---

## Implementation Order

| Step | What | Effort | Dependency |
|------|------|--------|------------|
| 1 | Download Monarch KG DuckDB + SSSOM | Quick | None |
| 2 | DuckDB filtering script (Python) | Medium | Step 1 |
| 3 | Python schema validator | Medium | Step 2 (needs data shape) |
| 4 | RU-aware batch loader | Medium | Steps 2, 3 |
| 5 | CUI migration (same_as edges) | Short | Step 4 |
| 6 | Retrieval query upgrade | Medium | Step 4 (needs data loaded) |
| 7 | Gene vertex type | Short | Step 2 (needs data shape) |

**Total estimated effort:** 2-3 weeks for a single developer, assuming existing Cosmos DB access and credentials.

---

## Risks

| Risk | Severity | Mitigation |
|------|----------|-----------|
| RU costs exceed budget during bulk load | High | DuckDB pre-filtering is mandatory. Temporary RU scale-up with immediate scale-down. |
| Three competing builders create conflicts | High | Monarch loader uses upsert only. Tags all data with `source="monarch-kg"`. |
| Cross-partition queries slow down app | Medium | Partition-aware vertex ordering during load. |
| Monarch data format changes between releases | Low | Pin to specific release version, not "latest". |
| Filtered subset misses important relationships | Medium | Start with 2-hop. Expand to 3-hop if clinical gaps found. |

---

## What This Does NOT Fix

These are fundamental Cosmos DB Gremlin limitations that cannot be worked around:

1. **No schema enforcement at DB level** — validation will always be application code, prone to bugs and drift across builders
2. **No typed edge collections** — any edge type can connect any vertex types; only Python validation prevents nonsense like `Gene --treats--> Gene`
3. **RU cost ceiling** — bulk operations will always be slow and expensive compared to local databases
4. **No named graphs** — clinical knowledge, patient records, and guideline data all share one flat container
5. **No full-text search** — cannot search "metformin" and traverse to related diseases in one query
6. **Single-hop optimization only** — multi-hop traversals (disease → phenotype → gene → drug) are expensive in Cosmos Gremlin

These limitations are architectural. They can be mitigated but not eliminated within the current platform.
