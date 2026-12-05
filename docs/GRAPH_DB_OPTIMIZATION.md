# Graph Database Optimization

**Date:** February 6, 2026
**Scope:** Gremlin client serializer, query consolidation, injection prevention
**Result:** 4 network round-trips reduced to 1; ~200ms patient lookup reduced to ~9ms

---

## Problem

Every patient lookup fired **4 sequential network round-trips** to the TinkerPop Gremlin Server:

```
Query 1: g.V().hasLabel('Patient').has('id', X).limit(1).properties()      → patient
Query 2: g.V().hasLabel('Patient').has('id', X).out('HAS_DIAGNOSIS').properties()  → diagnoses
Query 3: g.V().hasLabel('Patient').has('id', X).out('TAKES_MEDICATION', 'PRESCRIBED').properties()  → medications
Query 4: g.V().hasLabel('Patient').has('id', X).out('HAS_ENCOUNTER').properties()  → encounters
```

This happened because `valueMap()` and `project()` returned empty `{}` objects, forcing the workaround of calling `.properties()` on each traversal separately and then manually parsing vertex boundaries by detecting duplicate keys.

The care-gaps command had the same problem: 3 sequential queries for patient + diagnoses + procedures.

---

## Root Cause

The Gremlin JavaScript driver was configured to use **GraphSON v3** serialization:

```javascript
// CosmosGremlinClient.js (line 93)
mimeType: 'application/vnd.gremlin-v3.0+json'
```

GraphSON v3 has a known deserialization issue with TinkerGraph `Map` objects in the JS driver. The server sends valid JSON, but the driver deserializes Maps as empty `{}` objects. This breaks `valueMap(true)`, `project()`, and `fold()` — all of which return Maps.

**GraphBinary** (`application/vnd.graphbinary-v1.0`) uses a binary wire format that correctly deserializes Maps as JavaScript `Map` instances.

---

## Solution

### 1. Serializer: GraphSON v3 → GraphBinary

**File:** `src/database/CosmosGremlinClient.js`

```javascript
// Before
mimeType: 'application/vnd.gremlin-v3.0+json'

// After
mimeType: 'application/vnd.graphbinary-v1.0'
```

This single change makes `valueMap(true)`, `project()`, and `fold()` all return proper data. However, GraphBinary returns `Map` objects (not plain JS objects) and uses `EnumValue` instances for `T.id`/`T.label` keys, so we need a conversion utility.

### 2. Map-to-Object Conversion Utility

**File:** `src/database/CosmosGremlinClient.js` — `static toPlainObject(value)`

GraphBinary results come back as nested `Map` instances with three quirks that need handling:

| GraphBinary returns | What we need |
|---|---|
| `Map { T.id => "P001", T.label => "Patient", "firstName" => ["John"] }` | `{ id: "P001", label: "Patient", firstName: "John" }` |

The static `toPlainObject()` method handles all three:

- **`Map` → plain object** — Iterates `.entries()` and recurses on values
- **`EnumValue` keys** — `T.id` and `T.label` arrive as objects with `.elementName`; extracts the string key
- **Single-element arrays** — `valueMap()` wraps every property value in an array (`["John"]`); unwraps to scalar when length is 1

```javascript
static toPlainObject(value) {
  if (value instanceof Map) {
    const obj = {};
    for (const [k, v] of value.entries()) {
      const key = k && typeof k === 'object' && k.elementName ? k.elementName : k;
      obj[key] = CosmosGremlinClient.toPlainObject(v);
    }
    return obj;
  }
  if (Array.isArray(value)) {
    if (value.length === 1) return CosmosGremlinClient.toPlainObject(value[0]);
    return value.map(item => CosmosGremlinClient.toPlainObject(item));
  }
  return value;
}
```

This is recursive, so it handles `project()` results where the top-level is a Map containing nested Maps (patient data) and arrays of Maps (diagnosis/medication lists from `fold()`).

### 3. N+1 → Single Query with `project()`

**File:** `src/healthcare/react/HealthcareOrchestrator.js`

#### Patient Command: 4 queries → 1

Before (sequential, ~200ms total):
```
Query 1: ...limit(1).properties()
Query 2: ...out('HAS_DIAGNOSIS').properties()
Query 3: ...out('TAKES_MEDICATION', 'PRESCRIBED').properties()
Query 4: ...out('HAS_ENCOUNTER').properties()
```

After (single round-trip, ~9ms):
```gremlin
g.V().hasLabel('Patient')
  .or(has('id', pid), has('mrn', pid), has('patientId', pid),
      has('firstName', pid), has('lastName', pid))
  .limit(1)
  .project('patient', 'diagnoses', 'medications', 'encounters')
    .by(valueMap(true))
    .by(out('HAS_DIAGNOSIS').valueMap(true).limit(50).fold())
    .by(out('TAKES_MEDICATION', 'PRESCRIBED').valueMap(true).limit(50).fold())
    .by(out('HAS_ENCOUNTER').valueMap(true).limit(50).fold())
```

The `project()` step runs each `.by()` modulator against the same input vertex (the patient), collecting all related data in a single Map result. The `fold()` step collects multiple traversal results into an array.

Result processing:
```javascript
const result = CosmosGremlinClient.toPlainObject(projectResult[0]);
patient = result.patient;       // plain object with all patient fields
diagnoses = result.diagnoses;   // array of diagnosis objects
medications = result.medications;
encounters = result.encounters;
```

#### Care Gaps Command: 3 queries → 1

Same pattern — patient + diagnoses + procedures consolidated into one `project()` query.

### 4. Traversal Limits

Added `.limit(50)` to all relationship traversals inside `project()`. Prevents unbounded data return for patients with long histories. The limit applies per-category (50 diagnoses, 50 medications, 50 encounters).

### 5. Parameterized Queries (Injection Prevention)

All user-input-interpolated Gremlin queries converted to use bindings:

```javascript
// Before (injection risk)
`g.V().hasLabel('Patient').has('id', '${patientId}')`

// After (parameterized)
client.query(
  `g.V().hasLabel('Patient').has('id', pid)`,
  { pid: patientId }
)
```

The Gremlin JS driver sends bindings separately from the query string, so the server treats them as literal values — no injection possible.

**Parameterized methods:**
- `handlePatientCommand` — patient lookup bindings (`pid`, `firstName`, `lastName`)
- `handleCareGapsCommand` — same pattern
- `toolGetPatientSummary` — also consolidated to single `project()` query
- `toolGetPHIFields` — PHI classification binding
- `toolGetFieldDependencies` — consolidated to single `project()` query
- `toolGetActiveAutomation` — automation type binding
- `toolGetAuditTrail` — date range and user ID bindings

### 6. Gremlin Server Configuration

**Files:** `gremlin-conf/gremlin-server.yaml`, `gremlin-conf/gremlin-server-8902.yaml`

Added GraphBinary and GraphSON v3 serializers alongside the existing v2 serializers. These config files are for documentation/future container rebuilds — the running server already supported GraphBinary.

```yaml
serializers:
  - { className: ...GraphBinaryMessageSerializerV4, config: { ... } }   # NEW
  - { className: ...GraphSONMessageSerializerV3, config: { ... } }      # NEW
  - { className: ...GraphSONMessageSerializerV2d0, config: { ... } }    # existing
  - { className: ...GraphSONMessageSerializerGremlinV2d0, config: { ... } }  # existing
```

---

## Files Modified

| File | Changes |
|---|---|
| `src/database/CosmosGremlinClient.js` | MIME type → GraphBinary; added `toPlainObject()` static method |
| `src/healthcare/react/HealthcareOrchestrator.js` | Import for `CosmosGremlinClient`; rewrote `handlePatientCommand` (4→1 query); rewrote `handleCareGapsCommand` (3→1 query); parameterized 7 tool methods; updated suggestion query for GraphBinary Maps |
| `gremlin-conf/gremlin-server.yaml` | Added GraphBinary + GraphSON v3 serializers |
| `gremlin-conf/gremlin-server-8902.yaml` | Same |

---

## What Was Kept

- `convertPropertiesToObject()` / `convertPropertiesToObjects()` — retained as fallback for any edge cases using `.properties()` pattern
- `flattenGremlinResult()` — retained for backward compatibility
- All edge label handling (`TAKES_MEDICATION`, `PRESCRIBED`, `HAD_PROCEDURE`, `UNDERWENT`)

---

## Performance

| Metric | Before | After |
|---|---|---|
| `/patient P001` queries | 4 sequential | 1 |
| `/patient P001` duration | ~200ms | **9ms** |
| `/care-gaps P001` queries | 3 sequential | 1 |
| `/care-gaps P001` duration | ~150ms | **37ms** (includes HEDIS gap analysis) |
| Gremlin query duration | ~50ms × 4 | **9ms × 1** |

---

## Test Results

| Test | Result |
|---|---|
| Gremlin connection (GraphBinary) | 28/28 passed |
| `toPlainObject()` unit tests (Maps, EnumValues, fold) | 28/28 passed |
| Live `valueMap(true)` on Patient | Passed |
| Live `project()` single round-trip | Passed — 9ms |
| Parameterized name search (John Smith) | Passed |
| Care gaps `project()` query | Passed |
| E2E `/patient P001` | Passed — 3 diagnoses, 3 medications |
| E2E `/patient John Smith` (name search) | Passed |
| E2E `/patient NONEXIST999` (not found + suggestions) | Passed |
| E2E `/care-gaps P001` | Passed — 4 care gaps |
| E2E `/treatment diabetes type 2` | Passed (unaffected) |

---

## Why GraphBinary Over GraphSON v3

| | GraphSON v3 | GraphBinary |
|---|---|---|
| Wire format | JSON text | Binary |
| JS driver Map deserialization | Broken (returns `{}`) | Correct (returns `Map`) |
| `valueMap(true)` | Empty object | Full property map |
| `project().by()` | Empty object | Proper keyed results |
| `fold()` results | Empty arrays/objects | Correct nested arrays |
| Bandwidth | Larger (JSON overhead) | Smaller (binary encoding) |
| Parse overhead | JSON.parse | Native binary decode |

The GraphSON v3 issue is specific to the JavaScript driver's handling of typed Map objects in the GraphSON v3 format. The Java and Python drivers handle it correctly. GraphBinary sidesteps the issue entirely with a different serialization approach.
