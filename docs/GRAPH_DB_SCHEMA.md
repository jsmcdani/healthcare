# Servient Graph Database Schema

## Overview

This document defines the **authoritative schema** for the Servient ArangoDB graph database.
All recipes, intents, and services MUST reference collections that exist in this schema.

**Database**: `servient`
**Engine**: ArangoDB 3.11

---

## Collection Naming Convention

### Org-Scoped Collections
Pattern: `org_{orgId}_{collectionType}`

Example: `org_00Dcf000002TDjzEAG_apex_classes`

**IMPORTANT**: The `{orgId}` is the 18-character Salesforce Org ID.

### Global Collections
Pattern: `{collectionName}` (no org prefix)

Example: `users`, `organizations`, `sessions`

---

## ORG-SCOPED COLLECTIONS

These collections are created per-org during metadata ingestion.

### Metadata Collections (Document)

| Collection | Description | Key Fields | Ingested By |
|------------|-------------|------------|-------------|
| `org_{orgId}_apex_classes` | Apex class metadata + code | `Name`, `ApiVersion`, `Status`, `body`, `isTest` | ApexCodeService |
| `org_{orgId}_apex_triggers` | Apex trigger metadata | `Name`, `TableEnumOrId`, `ApiVersion`, `Status` | ApexCodeService |
| `org_{orgId}_flows` | Flow definitions | `fullName`, `status`, `triggerObject`, `xml` | FlowDefinitionService |
| `org_{orgId}_workflow_rules` | Workflow rule metadata | `fullName`, `objectName`, `active`, `xml` | MetadataIngestionService |
| `org_{orgId}_validation_rules` | Validation rule metadata | `fullName`, `objectName`, `Active`, `ErrorConditionFormula` | ValidationRuleService |
| `org_{orgId}_fields` | Custom/Standard field metadata | `objectName`, `fieldName`, `type`, `formula` | MetadataIngestionService |
| `org_{orgId}_formula_fields` | Formula field details | `objectName`, `fieldName`, `formulaText`, `referencedFields` | MetadataIngestionService |
| `org_{orgId}_profiles` | Profile definitions | `Name`, `Id`, `UserLicenseId` | PermissionIngestionService |
| `org_{orgId}_permission_sets` | Permission set definitions | `Name`, `Id`, `Label` | PermissionIngestionService |
| `org_{orgId}_permission_set_groups` | Permission set group definitions | `Name`, `Id`, `Label` | PermissionIngestionService |
| `org_{orgId}_users` | User records | `Name`, `Username`, `IsActive`, `ProfileId` | UserIngestionService |
| `org_{orgId}_layouts` | Page layout definitions | `fullName`, `objectName`, `fieldNames` | MetadataIngestionService |
| `org_{orgId}_reports` | Report definitions | `fullName`, `fieldReferences` | MetadataIngestionService |
| `org_{orgId}_dashboards` | Dashboard definitions | `fullName` | MetadataIngestionService |
| `org_{orgId}_flexipages` | Lightning page definitions | `fullName` | MetadataIngestionService |

### Permission Collections (Document)

| Collection | Description | Key Fields | Ingested By |
|------------|-------------|------------|-------------|
| `org_{orgId}_field_permissions` | Field-level security | `Field`, `ParentId`, `PermissionsRead`, `PermissionsEdit` | PermissionIngestionService |
| `org_{orgId}_object_permissions` | Object-level security | `SobjectType`, `ParentId`, `PermissionsRead`, `PermissionsCreate` | PermissionIngestionService |
| `org_{orgId}_permissions` | System permissions | `PermissionSetId`, `PermissionName` | PermissionIngestionService |
| `org_{orgId}_user_permissions` | User permission assignments | `userId`, `permissionSetId` | PermissionIngestionService |
| `org_{orgId}_capabilities` | Computed user capabilities | `userId`, `capabilities` | CapabilityGraphService |
| `org_{orgId}_user_capabilities` | User capability mapping | `userId`, `effectivePermissions` | CapabilityGraphService |

### Graph Edge Collections

| Collection | Description | Edge Pattern | Ingested By |
|------------|-------------|--------------|-------------|
| `org_{orgId}_edges` | **PRIMARY** metadata dependency edges | `_from` -> `_to` with `edgeType`, `sourceType`, `sourceName` | Pass 3 Ingestion |
| `org_{orgId}_e_grants` | Permission grant edges | Profile/PS -> Field/Object | PermissionIngestionService |
| `org_{orgId}_e_profile_grants_field` | Profile -> Field permission edges | Profile -> Field | PermissionIngestionService |
| `org_{orgId}_e_profile_grants_object` | Profile -> Object permission edges | Profile -> Object | PermissionIngestionService |
| `org_{orgId}_e_ps_grants_field` | PermissionSet -> Field edges | PS -> Field | PermissionIngestionService |
| `org_{orgId}_e_ps_grants_object` | PermissionSet -> Object edges | PS -> Object | PermissionIngestionService |
| `org_{orgId}_e_psg_contains_ps` | PSG contains PS edges | PSG -> PS | PermissionIngestionService |
| `org_{orgId}_e_user_assigned_ps` | User assigned PS edges | User -> PS | PermissionIngestionService |
| `org_{orgId}_e_user_assigned_psg` | User assigned PSG edges | User -> PSG | PermissionIngestionService |
| `org_{orgId}_e_user_has_profile` | User has Profile edges | User -> Profile | PermissionIngestionService |

### Analysis/Cache Collections

| Collection | Description | Key Fields | Created By |
|------------|-------------|------------|------------|
| `org_{orgId}_node_stats` | Computed node statistics | `nodeId`, `inboundCount`, `outboundCount` | TechnicalDebtService |
| `org_{orgId}_pattern_instances` | Detected anti-patterns | `patternType`, `components` | TechnicalDebtService |
| `org_{orgId}_profile_baselines` | Permission baselines | `profileId`, `baselineDate` | SecurityAuditService |
| `org_{orgId}_ir_plans` | IR transformation plans | `workflowId`, `plan` | WorkflowTransformService |
| `org_{orgId}_ps_bricks` | Permission Set building blocks | `brickId`, `permissions` | PermissionAnalysisService |
| `org_{orgId}_psg_compositions` | PSG composition analysis | `psgId`, `includedSets` | PermissionAnalysisService |
| `org_{orgId}_setup_audit_trail` | Setup audit trail records | `Action`, `CreatedDate`, `CreatedById` | AuditService |
| `org_{orgId}_workflow_discovery_results` | Workflow discovery cache | `objectName`, `workflows` | WorkflowService |
| `org_{orgId}_workflow_flows` | Generated Flow XML | `workflowId`, `flowXml` | FlowGenerationService |

---

## GLOBAL COLLECTIONS

### System Collections

| Collection | Description |
|------------|-------------|
| `users` | Platform users |
| `organizations` | Registered Salesforce orgs |
| `sessions` | User sessions |
| `user_sessions` | Session management |
| `user_invites` | User invitation records |
| `login_attempts` | Login audit trail |

### Service Collections

| Collection | Description |
|------------|-------------|
| `service_registry` | Registered services |
| `service_instances` | Running service instances |
| `service_events` | Service event log |
| `service_health` | Service health checks |

### Analytics Collections

| Collection | Description |
|------------|-------------|
| `analytics` | Analytics events |
| `api_usage` | API usage tracking |
| `recipe_executions` | Recipe execution history |
| `motif_recipe_stats` | Motif/recipe statistics |

### Admin Collections

| Collection | Description |
|------------|-------------|
| `admin_audit_log` | Admin action audit |
| `admin_approval_requests` | Approval workflow |
| `admin_feature_flags` | Feature flag config |
| `admin_prompts` | LLM prompt templates |
| `admin_service_configs` | Service configurations |

### Technical Debt Collections

| Collection | Description |
|------------|-------------|
| `technical_debt_items` | Detected debt items |
| `technical_debt_history` | Debt tracking over time |
| `technical_debt_remediation` | Remediation tracking |

---

## EDGE COLLECTION SCHEMA

### Primary Edge Collection: `org_{orgId}_edges`

This is the **main** edge collection used for graph traversals.

```json
{
  "_key": "unique_edge_id",
  "_from": "org_{orgId}_flows/Flow_Name",
  "_to": "org_{orgId}_fields/Account_Industry",
  "edgeType": "USES_FIELD",
  "sourceType": "Flow",
  "sourceName": "My_Flow_Name",
  "targetField": "Account.Industry",
  "context": "assignment",
  "createdAt": "2025-01-15T10:00:00Z"
}
```

**Edge Types**:
- `USES_FIELD` - Automation uses a field
- `REFERENCES` - General reference
- `DEPENDS_ON` - Formula dependency
- `TRIGGERS_ON` - Trigger fires on object
- `DISPLAYS` - Layout/Report displays field
- `VALIDATES` - Validation rule checks field

---

## COLLECTIONS THAT DO NOT EXIST

**WARNING**: These collections are NOT part of the schema and should NOT be referenced in recipes:

| Invalid Collection | Correct Approach |
|--------------------|------------------|
| `org_{orgId}_code_coverage` | Computed at runtime via `analysis/apexCodeQuality` step |
| `org_{orgId}_code_quality_issues` | Computed at runtime via `CodeQualityTechnicalDebtAnalyzer` |
| `org_{orgId}_objects` | Use `metadata_objects` (global) or query from `_fields` |
| `org_{orgId}_triggers` | Use `org_{orgId}_apex_triggers` |
| `org_{orgId}_workflows` | Use `org_{orgId}_workflow_rules` |
| `org_{orgId}_field_references` | Use `org_{orgId}_edges` |

---

## INTENT SYSTEM

### Tier 1 - Slash Commands (Direct Match)
Highest confidence, direct command execution.

| Command | Recipe | Description |
|---------|--------|-------------|
| `/help`, `/h`, `/?` | show-help | Show available commands |
| `/debt`, `/td` | debt-summary | Technical debt summary |
| `/apex`, `/code-quality` | apex-code-quality | Apex code analysis |
| `/workflows`, `/wf` | workflow-summary | Workflow summary |
| `/validations`, `/vr` | validation-rules-summary | Validation rules |
| `/profiles`, `/permissions` | profile-summary | Profile/permission summary |
| `/security`, `/audit` | security-audit | Security audit |
| `/coupling` | coupling-analysis | High coupling analysis |
| `/hotspots`, `/risk` | risk-cluster-view | Risk cluster graph |
| `/blast` | blast-radius | Blast radius analysis |
| `/impact` | field-impact-graph | Field impact graph |
| `/inventory` | full-inventory | Full metadata inventory |
| `/action-plan`, `/plan` | action-plan | Remediation action plan |
| `/quick-wins` | quick-wins | Quick win recommendations |
| `/migration` | migration-roadmap | Workflow migration roadmap |

### Tier 2 - Pattern Matching
Regex-based intent detection.

| Intent ID | Recipe | Pattern Example |
|-----------|--------|-----------------|
| `discover:objects` | object-inventory | "show me all objects" |
| `discover:fields` | field-inventory | "list fields on Account" |
| `analyze:field-risk` | field-risk-analysis | "which fields are risky" |
| `analyze:security` | security-audit | "security issues" |
| `impact:change` | impact-analysis | "what uses Lead.Status" |

### Tier 3 - Semantic Similarity
Embedding-based matching (future).

### Tier 4 - LLM Reasoning
ReAct-style LLM fallback for complex queries.

---

## RECIPE CATALOG

Total: 43 recipes

### Discovery Recipes
- `object-inventory` - List all objects
- `field-inventory` - List fields on object
- `full-inventory` - Complete metadata inventory
- `metadata-search` - Search across metadata

### Analysis Recipes
- `apex-code-quality` - Apex code quality (COMPUTED)
- `coupling-analysis` - High coupling detection
- `formula-analysis` - Formula complexity
- `orphaned-analysis` - Unused components
- `field-risk-analysis` - Field risk scoring
- `data-model-analysis` - Data model analysis

### Security Recipes
- `security-audit` - Security audit
- `permissions-exposure` - Permission exposure
- `profile-summary` - Profile overview
- `profile-compare` - Compare two profiles
- `compliance-risk` - Compliance analysis
- `sharing-analysis` - Sharing rule analysis

### Technical Debt Recipes
- `debt-summary` - Technical debt overview
- `prioritized-debt` - Prioritized debt list
- `action-plan` - Remediation plan (LLM)
- `quick-wins` - Easy fixes (LLM)
- `migration-roadmap` - Workflow migration (LLM)
- `security-fix` - Security fixes (LLM)
- `user-cleanup-plan` - User cleanup (LLM)

### Graph Visualization Recipes
- `risk-cluster-view` - Risk cluster graph
- `field-impact-graph` - Field impact graph
- `blast-radius` - Change blast radius

### Automation Recipes
- `workflow-summary` - Workflow overview
- `automation-summary` - All automation
- `validation-rules-summary` - Validation rules
- `object-automation` - Automation per object

### Utility Recipes
- `show-help` - Help/commands
- `system-status` - System health
- `change-history` - Metadata changes

---

## STEP HANDLERS

Steps are the building blocks for recipes.

### Haven (Database) Steps
- `haven/query` - Execute AQL query
- `haven/getNode` - Get single document
- `haven/getEdges` - Get edges for node
- `haven/traverse` - Graph traversal
- `haven/highCoupling` - Get high coupling nodes
- `haven/orphanedFields` - Find orphaned fields
- `haven/fieldSprawl` - Analyze field sprawl
- `haven/formulaChains` - Formula dependency chains

### Compute Steps
- `compute/aggregate` - Aggregate data (count, sum, avg, etc.)
- `compute/filter` - Filter data
- `compute/sort` - Sort data
- `compute/top` - Get top N items
- `compute/merge` - Merge multiple sources
- `compute/riskScore` - Calculate risk score

### Analysis Steps
- `analysis/apexCodeQuality` - **COMPUTE** code quality from apex_classes
- `analysis/impactAnalysis` - Field/component impact
- `analysis/technicalDebt` - Technical debt analysis
- `analysis/securityAudit` - Security audit
- `analysis/hotspotFields` - Find hotspot fields
- `analysis/sharedConnectors` - Find shared connectors
- `analysis/riskClusterGraph` - Build risk cluster graph
- `analysis/fieldImpactGraph` - Build field impact graph
- `analysis/orgSummary` - Org metadata summary
- `analysis/search` - Search metadata
- `analysis/objectAutomation` - Object automation
- `analysis/comparePermissions` - Compare permissions
- `analysis/fieldReferences` - Field references

### Format Steps
- `format/table` - Format as table
- `format/summary` - Format summary
- `format/cards` - Format as cards
- `format/graph` - Format for Cytoscape graph
- `format/markdown` - Format as markdown

### LLM Steps
- `llm/classify` - LLM classification
- `llm/analyze` - LLM analysis
- `llm/recommend` - LLM recommendations
- `llm/answer` - LLM Q&A
- `llm/extract` - LLM entity extraction

### Cache Steps
- `cache/get` - Get from cache
- `cache/set` - Set in cache
- `cache/invalidate` - Invalidate cache

---

## RECIPE STRUCTURE

```json
{
  "id": "recipe-id",
  "name": "Human Readable Name",
  "description": "What this recipe does",
  "version": "1.0.0",

  "input": {
    "required": ["orgId"],
    "optional": ["field", "threshold"],
    "defaults": { "threshold": 10 }
  },

  "steps": [
    {
      "id": "stepId",
      "step": "haven/query",
      "params": {
        "aql": "FOR x IN org_@orgId_collection RETURN x",
        "bindVars": {}
      }
    },
    {
      "id": "computeStep",
      "step": "compute/aggregate",
      "params": {
        "data": "$stepId",
        "groupBy": "type",
        "metrics": { "count": "count" }
      },
      "dependsOn": ["stepId"]
    }
  ],

  "output": {
    "data": {
      "results": "$computeStep",
      "total": "$stepId.length"
    },
    "uiConfig": {
      "primaryView": "table",
      "title": "Results",
      "sections": [...]
    },
    "suggestions": [...]
  },

  "cacheable": true,
  "ttl": 3600
}
```

---

## VALIDATION RULES

Before creating/modifying recipes:

1. **Collection exists**: Query collection name exists in schema above
2. **Correct naming**: Use `workflow_rules` not `workflows`, `apex_triggers` not `triggers`
3. **Edge collection**: Use `edges` not `field_references`
4. **Computed data**: Code quality issues are COMPUTED, not stored
5. **Step exists**: Step handler must be registered in StepRunner

---

## VERSION HISTORY

| Version | Date | Changes |
|---------|------|---------|
| 1.0.0 | 2025-12-06 | Initial schema documentation |

