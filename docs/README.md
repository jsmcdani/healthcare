# Servient Platform - Architecture Documentation

## Session Required Reading

Read this list at the start of every session to avoid architectural drift:

- `docs/SESSION_README.md`
- `docs/SESSION_STARTUP_README.md`

## Visual Architecture Diagrams

### Haven Layer Cache Architecture
**File**: [haven-layer-architecture.svg](./haven-layer-architecture.svg)

**Diagram Overview**:
- Shows the complete 5-layer cache architecture
- **Layer 0**: API Response Cache (Redis) - 500-2000ms
- **Layer 1**: Business Service Cache (Redis) - 10-50ms
- **Layer 2**: Session & Context Cache (Redis + Memory) - 1-10ms
- **Layer 3**: Prompt Template Cache (Memory) - <1ms
- **Layer 5**: Haven Layer (ArangoDB) - **50-100ms with ZERO API calls** ⚡

**Key Highlights**:
- 50-100x faster than Salesforce APIs
- Zero API calls = No rate limits
- Pre-computed graph analytics
- Snapshot-based versioning
- 10,488+ formula field references tracked

**Use Cases Shown**:
- Workflow Dashboard with real-time analytics
- Flow Deployment with pre-deployment checks
- Technical Debt Analysis with org-wide scoring

---

### Automated Service Generation Flow
**File**: [automated-service-generation-flow.svg](./automated-service-generation-flow.svg)

**Diagram Overview**:
Complete automation pipeline from idea to production in minutes:

1. **Interactive CLI Prompts** (~30 sec)
   - Service name, type, description
   - API route generation options

2. **Parallel Generation** (~2 min)
   - 2A: Service file with boilerplate
   - 2B: Orchestrator integration (3 edits)
   - 2C: API routes with rate limiting
   - 2D: Test file with mock setup

3. **Build Pipeline Integration** (~10 sec)
   - Automatic service integration on build
   - Zero manual orchestrator work

4. **Optional Customization** (30-60 min)
   - Implement business logic
   - Use implementation guide

5. **Deploy & Test** (~5 sec)
   - Service auto-loads on startup
   - Endpoints immediately available

**Before vs After**:
- **Before**: 30-60 minutes of manual work per service
- **After**: <5 minutes with automation
- **Time Saved**: 90%

**Supported Service Types**:
- **Haven Layer**: 50-100ms analytics (zero API calls)
- **AI Services**: LLM integration with prompt management
- **Business Logic**: Standard services with caching
- **Integration**: External API services (lazy-loaded)

---

## Other Architecture Diagrams

### Workflow Consolidation & Coalescing
**Files**:
- [consolidation-coalescing-architecture.svg](./consolidation-coalescing-architecture.svg)
- [consolidation-coalescing-architecture1.svg](./consolidation-coalescing-architecture1.svg)
- [consolidation-coalescing-architecture3.svg](./consolidation-coalescing-architecture3.svg)

**Description**: Original workflow-to-flow transformation architecture showing AI-native coalescing patterns.

---

## How to View

### In Browser
```bash
# Open in default browser
start docs/haven-layer-architecture.svg
start docs/automated-service-generation-flow.svg

# Or use VS Code
code docs/haven-layer-architecture.svg
code docs/automated-service-generation-flow.svg
```

### In GitHub
Diagrams automatically render in GitHub when viewing this README or the SVG files directly.

### In Documentation
Embed in Markdown:
```markdown
![Haven Layer Architecture](./docs/haven-layer-architecture.svg)
![Service Generation Flow](./docs/automated-service-generation-flow.svg)
```

---

## Related Documentation

- [CACHE_ARCHITECTURE_HAVEN_ANALYSIS.md](./CACHE_ARCHITECTURE_HAVEN_ANALYSIS.md) - Detailed cache architecture analysis
- [SERVICE_GENERATION_GUIDE.md](./SERVICE_GENERATION_GUIDE.md) - Complete service generation guide
- [HAVEN_LAYER_ARCHITECTURE.md](./HAVEN_LAYER_ARCHITECTURE.md) - Haven layer architecture overview
- [SERVIENT_ARCHITECTURE_COMPLETE.md](./SERVIENT_ARCHITECTURE_COMPLETE.md) - Platform architecture summary
- [CAPABILITY_UI_FUNCTIONALITY_MAP.md](./CAPABILITY_UI_FUNCTIONALITY_MAP.md) - Capability UI behavior map
- [CAPABILITY_UI_SPA_DESIGN.md](./CAPABILITY_UI_SPA_DESIGN.md) - SPA layout and navigation
- [UI_EDGE_DATA_CONTRACTS.md](./UI_EDGE_DATA_CONTRACTS.md) - UI payload contracts

---

## Architecture Highlights

### Performance Characteristics

| Layer | Storage | Latency | Use Case |
|-------|---------|---------|----------|
| Layer 0 | Redis | 500-2000ms | Salesforce API response caching |
| Layer 1 | Redis | 10-50ms | Business service denormalized data |
| Layer 2 | Redis + Memory | 1-10ms | Session & context data |
| Layer 3 | Memory | <1ms | Prompt templates |
| **Layer 5** | **ArangoDB** | **50-100ms** | **Graph analytics (zero API calls)** |

### Haven Layer Capabilities

**Technical Debt Analysis**:
- Circular dependency detection
- High coupling identification
- Consolidation opportunities
- Unused component tracking
- Complex formula chain analysis

**Pre-Deployment Safety**:
- Field reference validation
- Risk scoring (0-10 scale)
- Breaking change detection
- Migration plan generation

**Workflow Enrichment**:
- Impact analysis (what depends on me)
- Dependency tracking (what I depend on)
- Risk assessment
- Field dependency mapping

---

**Last Updated**: 2025-10-12
**Architecture Version**: 2.0 (with Haven Layer)
**Service Generation Version**: 1.0
