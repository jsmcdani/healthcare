# Architecture Compliance Checklist

**This document is MANDATORY reading before any code commit.**
**Code review MUST verify compliance with all rules below.**

---

## 1. Recipe System

### 1.1 Single Recipe Location
- [ ] All recipes MUST be in `/src/services/metadata-analytics/config/apps/{app-name}/recipes/`
- [ ] NO duplicate recipe IDs across locations
- [ ] Global recipes in `/config/recipes/` are DEPRECATED - do not add new ones

### 1.2 Recipe Structure
- [ ] Every recipe MUST have `id`, `name`, `description`, `version`
- [ ] Every recipe MUST have `output.data` AND `output.uiConfig`
- [ ] LLM steps MUST use `schema` parameter referencing a registered schema
- [ ] NO hardcoded data in recipes - use step results only

---

## 2. Intent Registry

### 2.1 Single Source of Truth
- [ ] ALL intent-to-recipe mappings MUST be in `/config/intents.json`
- [ ] NO hardcoded intent mappings in services or routes
- [ ] NO duplicate intent IDs

### 2.2 Intent Structure
- [ ] Every intent MUST have `id`, `recipe`, `tier`
- [ ] Triggers and patterns are optional but recommended
- [ ] `confidenceThreshold` required for pattern-based intents

---

## 3. Routes & Controllers

### 3.1 Routes.js Rules
- [ ] Routes MUST delegate to facades/services - NO business logic
- [ ] NO recipe-specific formatting in routes
- [ ] NO hardcoded if/else chains for recipe handling
- [ ] Response formatting MUST use uiConfig from recipe output

### 3.2 Facade Pattern
- [ ] Use `MetadataAnalyticsFacade.processQuery()` for NL queries
- [ ] Use `RecipeExecutor.execute()` for direct recipe execution
- [ ] Routes should be thin wrappers around facade methods

---

## 4. LLM & Structured Outputs

### 4.1 Schema Requirements
- [ ] All LLM analysis steps MUST have a registered schema
- [ ] Schemas MUST be in `/schemas/claude-outputs.schema.js`
- [ ] Schema MUST be registered in `StepRunner.js` schemaRegistry

### 4.2 Tool Use Pattern
- [ ] Structured outputs use `tool_choice` with `input_schema`
- [ ] NO raw JSON parsing of LLM responses without schema
- [ ] Temperature MUST be 0.1 or lower for structured outputs

### 4.3 Prompt Rules
- [ ] System prompts MUST instruct LLM to ONLY use provided data
- [ ] NO hallucination - prompts must say "do not invent"
- [ ] All data references must come from recipe step outputs

---

## 5. Database & Caching

### 5.1 ArangoDB
- [ ] Use `MultiOrgArangoStore` (NOT `ArangoStore`)
- [ ] All collections are org-scoped: `org_{orgId}_{collection}`
- [ ] NO hardcoded org IDs in code

### 5.2 Redis Cache
- [ ] Cache keys must include orgId
- [ ] TTL must be specified for all cache entries
- [ ] Use cache layers appropriately (L0-L3)

---

## 6. Code Organization

### 6.1 No Duplication
- [ ] Check for existing implementations before adding new code
- [ ] Reuse existing services and utilities
- [ ] If similar code exists in 2+ places, refactor to shared utility

### 6.2 File Naming
- [ ] Services: `{Name}Service.js` (PascalCase)
- [ ] Recipes: `{name}.recipe.json` (kebab-case)
- [ ] Schemas: `{name}.schema.js` (kebab-case)

---

## 7. Before Commit Checklist

### 7.1 Self-Review
- [ ] Read this entire document
- [ ] Verify no hardcoded org IDs, tokens, or secrets
- [ ] Verify no duplicate recipe/intent IDs created
- [ ] Verify routes don't contain business logic

### 7.2 Testing
- [ ] Server starts without errors
- [ ] Health endpoint responds
- [ ] Changed functionality tested manually
- [ ] No console errors in browser

### 7.3 Dependencies
- [ ] Check what other code references changed files
- [ ] Verify no breaking changes to existing APIs
- [ ] Update any dependent code if API changes

---

## 8. Prohibited Actions

### 8.1 NEVER Do These
- [ ] NEVER remove working code without explicit permission
- [ ] NEVER hardcode NODE_ENV in Dockerfile or scripts
- [ ] NEVER use `ArangoStore` directly (use `MultiOrgArangoStore`)
- [ ] NEVER add recipe-specific if/else chains in routes
- [ ] NEVER commit without testing server startup

### 8.2 Always Ask First
- [ ] Before removing any method or function
- [ ] Before changing API endpoint signatures
- [ ] Before modifying database schema
- [ ] Before changing authentication flow

---

## 9. Review Process

### 9.1 Pre-Commit Review
1. Run through this checklist
2. Verify all boxes can be checked
3. If ANY box cannot be checked, FIX before committing

### 9.2 Code Review Questions
- Does this change follow the facade pattern?
- Is there any hardcoded logic that should be in config?
- Are there any duplicate implementations?
- Does this break any existing functionality?

---

**Last Updated:** 2026-01-05
**Version:** 1.0.0
