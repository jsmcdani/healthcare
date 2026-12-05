# Healthcare Architecture Glossary

## Core Terms

| Term | Definition |
|------|------------|
| **Knowledge Pack** | Structured clinical data (guidelines, drug formularies, reference ranges, care gap definitions). The SOURCE of truth that prompts are generated FROM. |
| **Intent** | What the user is trying to do. Detected from query patterns (e.g., `/treatment diabetes` → `treatment-recommendation` intent). |
| **Intent Mode** | Execution context that governs behavior. Examples: `CLINICAL_DECISION_SUPPORT`, `PHI_PROTECTION`, `EMERGENCY_TRIAGE`. |
| **Policy** | Rules that govern what's allowed. Evaluated before/after operations. Can block, require review, or modify behavior. |
| **Recipe** | A multi-step workflow that executes when an intent is matched. Contains steps like `query`, `transform`, `llm.analyze`. |
| **Recipe Step** | One action in a recipe. Types: `query` (fetch data), `transform` (reshape), `validate` (check rules), `llm.analyze` (call AI). |
| **AI Expert** | A specialized LLM configuration with domain-specific system prompt, output contract, and escalation rules. Called BY recipe steps. |
| **System Prompt** | Instructions given to the LLM defining its role and constraints. Should be GENERATED from Knowledge Pack data, not hand-written. |
| **Output Contract** | JSON Schema defining the structured output format an AI Expert must produce. Enables validation. |
| **Reason Contract** | The full audit trail: what intent was detected, what steps ran, what reasoning was applied, what assertions passed. |
| **Correctness Assertion** | A validation rule applied to output (e.g., `has_evidence`, `risk_level_valid`, `confidence_threshold`). |
| **Escalation** | When output triggers review by a higher-level expert (e.g., high-risk → physician_ai review). |
| **Calibration Test** | Gold-standard test cases with known correct answers used to validate AI Expert accuracy. |
| **Ground Truth** | Known correct answers for specific inputs. Used to calibrate and score AI Expert performance. |
| **Decision Artifact** | The structured output of a healthcare query: output data + reasoning + correctness + metadata. |

---

## Architecture Terms

| Term | Definition |
|------|------------|
| **Control Plane** | Decides what is allowed: intent resolution, policies, guardrails, risk posture, recipe selection. **Deterministic - no LLM.** |
| **Execution Plane** | Does the work: runs recipes, validates schemas, enforces gates, produces decision artifacts. **Deterministic - LLM is one bounded step at most.** |
| **Interpretation Plane** | Explains results: renders artifacts into UI, optionally uses LLM for summarization. **Never changes decisions.** |
| **Builder App** | Thin UI that configures intent/policies/recipes and renders decision artifacts. NOT a decision engine. |
| **Worker Agent** | Offline scheduled computation (nightly) that proposes changes requiring approval. NOT a chatbot. |
| **Contract Envelope** | Schema-validated data crossing any boundary. No blobs, no implicit shapes. |

---

## Key Principles

### Prompts Come FROM Knowledge Packs

**WRONG approach:**
- User manually writes system prompt for AI Expert
- Prompt is static, not grounded in authoritative data

**RIGHT approach:**
- Knowledge Pack contains clinical guidelines
- System prompt is GENERATED dynamically from knowledge pack data
- Guidelines injected at runtime, not typed by user

### LLM Usage Rules

**LLM steps are ONLY for:**
- Explanation text
- Summarization of bounded evidence
- Clinician-friendly narrative
- "Why" statements based on already-computed outputs

**LLM steps are NEVER for:**
- Selecting evidence
- Traversing the graph
- Deciding relevance
- Routing recipes
- Risk gating
- Concluding beyond allowed output class

### Build Order

```
1. Intent Mode (what context governs behavior)
2. Intent (what user wants to do)
3. Knowledge Packs (scoped data for this intent)
4. Reasons/Steps (what needs to happen)
5. AI Agent (only for LLM steps, with generated prompts)
```

---

## Contract-First Rule

> **If data crosses a boundary, it must be schema-validated.**

Boundaries include:
- UI/Flow → API request
- Recipe step input/output
- Adapter interfaces (database reads)
- Offline agent outputs (packs/proposals)
- Approvals

**No blobs. No implicit shapes. No "just JSON."**
