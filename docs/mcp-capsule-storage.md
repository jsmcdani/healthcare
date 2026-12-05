# MCP Capsule Storage & Cache Tags

Claude MCP agents must see every state change immediately, but we also need durable retention so Inspectors can audit history. Capsules therefore follow Servient’s “cache-first” rule:

1. **Redis (primary read/write)** – Hot session data lives in Redis (CacheManager) with deterministic tags.
2. **ArangoDB (authoritative store)** – Every checkpoint is persisted to `org_{orgId}_agent_capsules` so history survives Redis flushes and inspectors can replay deterministic steps.

Cache-first ensures that:
- Builder/Inspector agents always hit Redis for low latency.
- ArangoDB stays consistent via write-behind (Redis writes immediately; Arango writes sync/async depending on TTL settings).

---

## Redis Layout

Capsules are cached in Layer 2 (context/profile cache) alongside other session state.

```
Key:   capsule:org:{orgId}:app:{appId}:user:{userId}
Value: Serialized capsule (stringified JSON)
TTL:   24 hours (refresh on each write)
Tags:
  - capsule
  - capsule:org:{orgId}
  - capsule:app:{appId}
  - capsule:user:{userId}
```

### Redis Contract

- Writes must go through the shared `CacheManager` so invalidation works across services.
- `CacheManager.setJSON` with tag support ensures we can flush all capsules for an org or app in one call.
- Capsule metadata (`capsuleId`, timestamps) stays inside the JSON payload.

### Layer Selection

- **Layer 2 (Context/Profile)** holds capsules because they are org+user scoped and change frequently.
- Optionally mirror high-traffic capsules in Layer 1 if an app requires sub-millisecond access.

---

## ArangoDB Layout

Create a per-org collection:

```
Collection: org_{orgId}_agent_capsules
Document: {
  _key: "{capsuleId}",
  orgId, appId, userId,
  createdAt, updatedAt,
  data: <capsule object>,
  tags: ["capsule", "app:flow-optimizer", ...],
  notes: [{ timestamp, author, text }],
  pinned: false
}
Indexes:
  - hash on appId
  - hash on userId
  - persistent on updatedAt
```

### Persistence Flow

1. Builder agent writes capsule via CapsuleStore.
2. CapsuleStore writes to Redis immediately (CacheManager) and enqueues an Arango write (same event loop).
3. For high-volume updates, batch Arango writes every N seconds to avoid thrash.

---

## Capsule Tags & Invalidations

| Tag | Purpose |
| --- | --- |
| `capsule` | Global namespace for all capsules |
| `capsule:org:{orgId}` | Invalidate capsules when an org is reset |
| `capsule:app:{appId}` | Flush when an app’s schema changes |
| `capsule:user:{userId}` | Clear user-specific state |

**New rule**: When change manifests mention capsule schema updates, the deploy script must trigger invalidation for relevant tags so stale capsules don’t break MCP flows.

---

## Implementation Notes

- CapsuleStore should accept `cache` and `arango` handles from the orchestrator so it uses the existing MultiOrgArangoStore + CacheManager.
- Redis writes happen through `cache.setJSON(key, value, { ttl, tags })`.
- Arango writes go through `await arango.saveOrgDocument(orgId, 'agent_capsules', doc)`.
- All reads use Redis first; on miss, load from Arango and repopulate Redis.
- Inspectors can fetch a capsule directly from Arango via `/api/analytics/session/:capsuleId?source=arango` to avoid cache poisoning.

---

## Next Steps

1. Add collection creation to setup scripts (`setup-v3-collections.mjs`).
2. Update `AgentCapsuleStore` to use CacheManager + MultiOrgArangoStore instead of the in-memory placeholder.
3. Document capsule tags in `docs/orgagent-drift-control-policy.md` so validators enforce manifest updates when schema changes.
