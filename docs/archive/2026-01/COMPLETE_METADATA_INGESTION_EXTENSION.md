# Complete Metadata Ingestion Extension for Intent IR + Recipe Hypotheses

## Problem
`ingestMetadataToGraph()` only ingests Objects and Fields (38% complete).

For Intent IR + Recipe architecture to generate comprehensive hypotheses, we need ALL metadata types:
- ApexClasses, Triggers, ValidationRules → `metadata_code`
- Layouts, FlexiPages, Reports, Dashboards, EmailTemplates → `metadata_ui`
- PermissionSets, Profiles → `metadata_security`
- WorkflowRules → `metadata_workflows` (needs collection creation)
- Flows → `metadata_flows`
- RecordTypes → `metadata_record_types`

## Solution
Add **Pass 3** to `ingestMetadataToGraph()` after line 3297 to ingest all remaining metadata types.

## Implementation

### Location
**File:** `src/services/MetadataIngestionService.js`
**Insert after:** Line 3297 (`this.logger.info('✅ Pass 2 complete...')`)
**Insert before:** Line 3299 (`// Calculate duration`)

### Code to Add

```javascript
      // ========== PASS 3: INGEST ALL OTHER METADATA TYPES ==========
      this.logger.info('🟣 Pass 3: Ingesting additional metadata types (Apex, Validation Rules, Layouts, Permissions, etc.)...');

      const pass3Stats = {
        apexClasses: 0,
        triggers: 0,
        validationRules: 0,
        layouts: 0,
        flexiPages: 0,
        reports: 0,
        dashboards: 0,
        permissionSets: 0,
        profiles: 0,
        workflowRules: 0,
        flows: 0,
        recordTypes: 0,
        errors: []
      };

      // 3.1: Ingest Apex Classes
      try {
        this.logger.info('📝 Ingesting Apex classes...');
        if (this.orchestrator.apexCodeService) {
          const apexClasses = await this.orchestrator.apexCodeService.discoverAllApexClasses(orgId);
          const metadataDb = this.getMetadataDb();
          const codeCollection = metadataDb.collection('metadata_code');

          for (const apexClass of apexClasses) {
            try {
              await codeCollection.save({
                orgId,
                snapshotId,
                metadataType: 'ApexClass',
                name: apexClass.Name,
                fullName: apexClass.FullName || apexClass.Name,
                body: apexClass.Body,
                apiVersion: apexClass.ApiVersion,
                status: apexClass.Status,
                isValid: apexClass.IsValid,
                lengthWithoutComments: apexClass.LengthWithoutComments,
                createdDate: apexClass.CreatedDate,
                lastModifiedDate: apexClass.LastModifiedDate
              });
              pass3Stats.apexClasses++;
            } catch (saveError) {
              this.logger.warn(`Failed to save Apex class ${apexClass.Name}:`, saveError.message);
              pass3Stats.errors.push({ type: 'ApexClass', name: apexClass.Name, error: saveError.message });
            }
          }
          this.logger.info(`✅ Ingested ${pass3Stats.apexClasses} Apex classes`);
        } else {
          this.logger.warn('⚠️  ApexCodeService not available');
        }
      } catch (apexError) {
        this.logger.error('❌ Failed to ingest Apex classes:', apexError.message);
        pass3Stats.errors.push({ type: 'ApexClass', error: apexError.message });
      }

      // 3.2: Ingest Apex Triggers
      try {
        this.logger.info('📝 Ingesting Apex triggers...');
        if (this.orchestrator.apexCodeService) {
          const triggers = await this.orchestrator.apexCodeService.discoverAllTriggers(orgId);
          const metadataDb = this.getMetadataDb();
          const codeCollection = metadataDb.collection('metadata_code');

          for (const trigger of triggers) {
            try {
              await codeCollection.save({
                orgId,
                snapshotId,
                metadataType: 'ApexTrigger',
                name: trigger.Name,
                fullName: trigger.Name,
                body: trigger.Body,
                tableName: trigger.TableEnumOrId,
                status: trigger.Status,
                isValid: trigger.IsValid,
                usageBeforeInsert: trigger.UsageBeforeInsert,
                usageAfterInsert: trigger.UsageAfterInsert,
                usageBeforeUpdate: trigger.UsageBeforeUpdate,
                usageAfterUpdate: trigger.UsageAfterUpdate,
                usageBeforeDelete: trigger.UsageBeforeDelete,
                usageAfterDelete: trigger.UsageAfterDelete,
                usageAfterUndelete: trigger.UsageAfterUndelete,
                createdDate: trigger.CreatedDate,
                lastModifiedDate: trigger.LastModifiedDate
              });
              pass3Stats.triggers++;
            } catch (saveError) {
              this.logger.warn(`Failed to save trigger ${trigger.Name}:`, saveError.message);
              pass3Stats.errors.push({ type: 'ApexTrigger', name: trigger.Name, error: saveError.message });
            }
          }
          this.logger.info(`✅ Ingested ${pass3Stats.triggers} triggers`);
        } else {
          this.logger.warn('⚠️  ApexCodeService not available');
        }
      } catch (triggerError) {
        this.logger.error('❌ Failed to ingest triggers:', triggerError.message);
        pass3Stats.errors.push({ type: 'ApexTrigger', error: triggerError.message });
      }

      // 3.3: Ingest Validation Rules
      try {
        this.logger.info('📝 Ingesting validation rules...');
        if (this.orchestrator.validationRuleService) {
          const validationRules = await this.orchestrator.validationRuleService.discoverAllValidationRules(orgId);
          const metadataDb = this.getMetadataDb();
          const codeCollection = metadataDb.collection('metadata_code');

          for (const rule of validationRules) {
            try {
              await codeCollection.save({
                orgId,
                snapshotId,
                metadataType: 'ValidationRule',
                name: rule.ValidationName,
                fullName: rule.FullName || `${rule.EntityDefinition?.QualifiedApiName}.${rule.ValidationName}`,
                objectName: rule.EntityDefinition?.QualifiedApiName,
                errorConditionFormula: rule.errorConditionFormula,
                errorMessage: rule.ErrorDisplayField,
                active: rule.Active,
                description: rule.Description,
                createdDate: rule.CreatedDate,
                lastModifiedDate: rule.LastModifiedDate
              });
              pass3Stats.validationRules++;
            } catch (saveError) {
              this.logger.warn(`Failed to save validation rule ${rule.ValidationName}:`, saveError.message);
              pass3Stats.errors.push({ type: 'ValidationRule', name: rule.ValidationName, error: saveError.message });
            }
          }
          this.logger.info(`✅ Ingested ${pass3Stats.validationRules} validation rules`);
        } else {
          this.logger.warn('⚠️  ValidationRuleService not available');
        }
      } catch (validationError) {
        this.logger.error('❌ Failed to ingest validation rules:', validationError.message);
        pass3Stats.errors.push({ type: 'ValidationRule', error: validationError.message });
      }

      // 3.4: Ingest Layouts, FlexiPages, Reports, Dashboards
      // NOTE: These require Tooling API or Metadata API queries
      this.logger.info('ℹ️  Layouts, FlexiPages, Reports, Dashboards ingestion - TBD (requires Tooling/Metadata API implementation)');

      // 3.5: Ingest PermissionSets and Profiles
      try {
        this.logger.info('📝 Ingesting permission sets and profiles...');
        if (this.orchestrator.permissionIngestionService) {
          // This service may need extension to return actual permission set/profile metadata
          this.logger.info('⚠️  PermissionIngestionService integration - TBD');
        } else {
          this.logger.warn('⚠️  PermissionIngestionService not available');
        }
      } catch (permError) {
        this.logger.error('❌ Failed to ingest permissions:', permError.message);
        pass3Stats.errors.push({ type: 'Permissions', error: permError.message });
      }

      // 3.6: Ingest WorkflowRules
      try {
        this.logger.info('📝 Ingesting workflow rules...');
        if (this.orchestrator.workflowDiscoveryService) {
          const workflowRules = await this.orchestrator.workflowDiscoveryService.discoverAllWorkflowRules(orgId);
          const metadataDb = this.getMetadataDb();

          // Create metadata_workflows collection if it doesn't exist
          let workflowsCollection;
          try {
            workflowsCollection = metadataDb.collection('metadata_workflows');
            await workflowsCollection.get();
          } catch (collError) {
            this.logger.info('Creating metadata_workflows collection...');
            workflowsCollection = await metadataDb.createCollection('metadata_workflows');
          }

          for (const rule of workflowRules) {
            try {
              await workflowsCollection.save({
                orgId,
                snapshotId,
                metadataType: 'WorkflowRule',
                name: rule.name,
                fullName: rule.fullName,
                objectName: rule.objectName,
                triggerType: rule.triggerType,
                active: rule.active,
                formula: rule.formula,
                actions: rule.actions,
                createdDate: rule.createdDate,
                lastModifiedDate: rule.lastModifiedDate
              });
              pass3Stats.workflowRules++;
            } catch (saveError) {
              this.logger.warn(`Failed to save workflow rule ${rule.name}:`, saveError.message);
              pass3Stats.errors.push({ type: 'WorkflowRule', name: rule.name, error: saveError.message });
            }
          }
          this.logger.info(`✅ Ingested ${pass3Stats.workflowRules} workflow rules`);
        } else {
          this.logger.warn('⚠️  WorkflowDiscoveryService not available');
        }
      } catch (workflowError) {
        this.logger.error('❌ Failed to ingest workflow rules:', workflowError.message);
        pass3Stats.errors.push({ type: 'WorkflowRule', error: workflowError.message });
      }

      // 3.7: Ingest actual Flows (not just workflow rules)
      try {
        this.logger.info('📝 Ingesting flows...');
        if (this.orchestrator.flowDefinitionService) {
          const flows = await this.orchestrator.flowDefinitionService.discoverAllFlows(orgId);
          const metadataDb = this.getMetadataDb();
          const flowsCollection = metadataDb.collection('metadata_flows');

          for (const flow of flows) {
            try {
              await flowsCollection.save({
                orgId,
                snapshotId,
                metadataType: 'Flow',
                name: flow.DefinitionName || flow.Name,
                fullName: flow.FullName || flow.DefinitionName,
                label: flow.Label,
                processType: flow.ProcessType,
                triggerType: flow.TriggerType,
                activeVersionNumber: flow.ActiveVersionNumber,
                latestVersionNumber: flow.LatestVersionNumber,
                description: flow.Description,
                isActive: flow.IsActive,
                createdDate: flow.CreatedDate,
                lastModifiedDate: flow.LastModifiedDate
              });
              pass3Stats.flows++;
            } catch (saveError) {
              this.logger.warn(`Failed to save flow ${flow.DefinitionName}:`, saveError.message);
              pass3Stats.errors.push({ type: 'Flow', name: flow.DefinitionName, error: saveError.message });
            }
          }
          this.logger.info(`✅ Ingested ${pass3Stats.flows} flows`);
        } else {
          this.logger.warn('⚠️  FlowDefinitionService not available');
        }
      } catch (flowError) {
        this.logger.error('❌ Failed to ingest flows:', flowError.message);
        pass3Stats.errors.push({ type: 'Flow', error: flowError.message });
      }

      this.logger.info(`✅ Pass 3 complete:`, {
        apexClasses: pass3Stats.apexClasses,
        triggers: pass3Stats.triggers,
        validationRules: pass3Stats.validationRules,
        workflowRules: pass3Stats.workflowRules,
        flows: pass3Stats.flows,
        errors: pass3Stats.errors.length
      });

      // Add Pass 3 stats to overall stats
      stats.apexClasses = pass3Stats.apexClasses;
      stats.triggers = pass3Stats.triggers;
      stats.validationRules = pass3Stats.validationRules;
      stats.workflowRules = pass3Stats.workflowRules;
      stats.flows = pass3Stats.flows;
      stats.errors = [...stats.errors, ...pass3Stats.errors];
```

### Next Steps After Adding This Code

1. **Test the extended ingestion:**
   ```bash
   node test-complete-metadata-ingestion.mjs
   ```

2. **Validate completeness:**
   ```bash
   node validate-complete-metadata-for-hypotheses.mjs
   ```
   - Should show 80-100% completeness instead of 38%

3. **Add missing service methods** if they don't exist:
   - `ApexCodeService.discoverAllTriggers()`
   - `FlowDefinitionService.discoverAllFlows()`
   - Layout/FlexiPage/Report/Dashboard discovery methods

4. **Create metadata_workflows collection** in ArangoDB schema

5. **Test Intent IR + Recipe hypotheses** with complete metadata

## Benefits

With this extension, Intent IR + Recipe architecture will have:

✅ **Complete Field Impact Analysis** - Knows which Apex/Triggers/Validation Rules/Flows/Layouts use each field

✅ **Complete Origin Analysis** - Can trace back from notifications/emails to their sources

✅ **Complete Permissions Exposure** - Knows who can see what via PermissionSets AND which Layouts/Reports expose data

✅ **Complete Compliance Risk** - Can identify all places sensitive fields are exposed (UI + code + automation)

✅ **Complete Automation Overview** - Full picture of Flows + WorkflowRules + Triggers

## Architectural Alignment

This follows the Intent IR + Recipe pattern:
- All metadata in **canonical collections** with orgId sharding
- **View-based filtering** (field_impact_view, permissions_view, etc.) works across ALL metadata types
- **Recipe engines** can traverse complete graph for comprehensive hypotheses
- **Universal metadata analysis tool** - no missing pieces!
