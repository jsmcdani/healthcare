import { Logger } from '../utils/logger.js';

export default class WorkflowPrefilterService {
  constructor(orchestrator) {
    this.logger = new Logger('WorkflowPrefilterService');
    this.orchestrator = orchestrator;
  }

  /**
   * Intelligently group workflows by their primary action types
   * This enables better coalescing by ensuring similar actions are grouped together
   */
  async groupWorkflowsByActionType(workflows, options = {}) {
    try {
      this.logger.info(`Starting intelligent workflow grouping for ${workflows.length} workflows`);

      // Save input workflows to database
      try {
        if (this.orchestrator?.store) {
          const orgId = options.orgId || 'system';
          const sessionId = options.sessionId || `wf_session_${new Date().toISOString().replace(/[:.]/g, '-')}`;
          const inputDocument = {
            timestamp: new Date().toISOString(),
            sessionId: sessionId,
            type: 'workflow_grouping_input',
            objectType: options.objectType || 'Object',
            workflowCount: workflows.length,
            workflows: workflows,
            orgId: orgId,
            userId: options.userId || 'system'
          };

          await this.orchestrator.store.saveOrgDocument(orgId, 'workflow_processing_inputs', inputDocument);
          this.logger.info('Saved workflow grouping input to database');
        }
      } catch (error) {
        this.logger.warn('Failed to save grouping input to database:', error);
      }

      // Helper function to get actions from workflow data structure
      const getActions = (workflow) => {
        // Actions can be at metadata.actions or metadata.metadata.actions
        return workflow?.metadata?.actions || workflow?.metadata?.metadata?.actions || workflow?.actions || [];
      };

      // Initialize groups based on actual patterns found in Lead workflow analysis
      const groups = {};

      // Analyze each workflow and group by business logic patterns
      workflows.forEach(workflow => {
        const name = workflow.name || workflow.metadata?.name || '';
        const actions = getActions(workflow);
        const hasTimeTriggers = workflow?.metadata?.workflowTimeTriggers?.length > 0 ||
                               workflow?.metadata?.metadata?.workflowTimeTriggers?.length > 0;

        // Time-based workflows get special handling
        if (hasTimeTriggers) {
          if (!groups.time_based) {
            groups.time_based = {
              label: "Time-Based Workflows",
              workflows: [],
              actionTypes: ["TimeBased"],
              recommendedStrategy: "careful_analysis",
              priority: 5
            };
          }
          groups.time_based.workflows.push(workflow);
        }
        // Lead Status transitions (biggest group - 17 workflows typical)
        else if (name.includes('Lead Status') &&
                 (name.includes('Qualified') || name.includes('Assigned') ||
                  name.includes('Contacted') || name.includes('Unqualified'))) {
          if (!groups.lead_status_transitions) {
            groups.lead_status_transitions = {
              label: "Lead Status Transitions",
              workflows: [],
              actionTypes: ["FieldUpdate"],
              recommendedStrategy: "intelligent_consolidation",
              priority: 1,
              notes: "Large group - may need sub-grouping (Lease vs Purchase)"
            };
          }
          groups.lead_status_transitions.workflows.push(workflow);
        }
        // Notifications + Tasks (combined as you specified - ~8 workflows)
        else if (name.includes('Hour') || name.includes('Notification') ||
                 name.includes('Qualification Required') ||
                 actions.some(a => a.type === 'Task' || a.type === 'Alert' || a.type === 'EmailAlert')) {
          if (!groups.notifications_and_tasks) {
            groups.notifications_and_tasks = {
              label: "Notifications and Tasks",
              workflows: [],
              actionTypes: ["Task", "Alert", "EmailAlert"],
              recommendedStrategy: "selective_merge",
              priority: 2,
              notes: "Tasks and notifications grouped for potential coalescing"
            };
          }
          groups.notifications_and_tasks.workflows.push(workflow);
        }
        // Lead Interest field synchronization (~3 workflows)
        else if (name.includes('Lead Interest')) {
          if (!groups.lead_interest_sync) {
            groups.lead_interest_sync = {
              label: "Lead Interest Field Sync",
              workflows: [],
              actionTypes: ["FieldUpdate"],
              recommendedStrategy: "consolidation",
              priority: 3,
              notes: "Field synchronization - good coalescing candidate"
            };
          }
          groups.lead_interest_sync.workflows.push(workflow);
        }
        // Time Delay workflows
        else if (name.includes('Time Delay')) {
          if (!groups.time_delays) {
            groups.time_delays = {
              label: "Time Delay Logic",
              workflows: [],
              actionTypes: ["FieldUpdate"],
              recommendedStrategy: "careful_analysis",
              priority: 4,
              notes: "Complex timing logic - evaluate carefully"
            };
          }
          groups.time_delays.workflows.push(workflow);
        }
        // Other field updates (Lead Dead, Owner Changed, etc.)
        else {
          if (!groups.other_field_updates) {
            groups.other_field_updates = {
              label: "Other Field Updates",
              workflows: [],
              actionTypes: ["FieldUpdate"],
              recommendedStrategy: "individual_analysis",
              priority: 6,
              notes: "Miscellaneous updates - may keep separate"
            };
          }
          groups.other_field_updates.workflows.push(workflow);
        }
      });

      // Build response with counts
      const groupedResult = {
        totalWorkflows: workflows.length,
        groups: {}
      };

      // Only include non-empty groups
      Object.entries(groups).forEach(([key, group]) => {
        if (group.workflows.length > 0) {
          groupedResult.groups[key] = {
            label: group.label,
            workflows: group.workflows,
            count: group.workflows.length,
            actionTypes: group.actionTypes,
            recommendedStrategy: group.recommendedStrategy,
            priority: group.priority,
            percentage: ((group.workflows.length / workflows.length) * 100).toFixed(1) + '%'
          };
        }
      });

      console.log(`Grouped ${workflows.length} workflows into ${Object.keys(groupedResult.groups).length} groups`);

      return groupedResult;

    } catch (error) {
      this.orchestrator.logger.error('Error in intelligent workflow grouping:', error);
      throw error;
    }
  }

  /**
   * Determine the primary category for a workflow based on its actions
   */
  determineWorkflowCategory(workflow) {
    const actionCounts = {
      fieldUpdates: 0,
      emailAlerts: 0,
      tasks: 0,
      outboundMessages: 0,
      apexActions: 0,
      crossObject: 0
    };

    // Count actions
    if (workflow.actions) {
      workflow.actions.forEach(action => {
        switch (action.type) {
          case 'FieldUpdate':
            actionCounts.fieldUpdates++;
            break;
          case 'Alert':
          case 'EmailAlert':
            actionCounts.emailAlerts++;
            break;
          case 'Task':
            actionCounts.tasks++;
            break;
          case 'OutboundMessage':
            actionCounts.outboundMessages++;
            break;
          case 'ApexAction':
            actionCounts.apexActions++;
            break;
          default:
            // Check for cross-object references
            if (this.isCrossObjectAction(action)) {
              actionCounts.crossObject++;
            }
        }
      });
    }

    // Determine category based on action composition
    const totalActions = Object.values(actionCounts).reduce((sum, count) => sum + count, 0);

    // Complex logic takes precedence
    if (actionCounts.apexActions > 0 || actionCounts.crossObject > 0) {
      return this.actionTypeCategories.COMPLEX;
    }

    // Integration actions are important
    if (actionCounts.outboundMessages > 0) {
      return this.actionTypeCategories.INTEGRATION;
    }

    // Notifications (combine email and tasks)
    const notificationCount = actionCounts.emailAlerts + actionCounts.tasks;
    if (notificationCount > 0) {
      return this.actionTypeCategories.NOTIFICATION;
    }

    // Field updates
    if (actionCounts.fieldUpdates > 0) {
      return this.actionTypeCategories.FIELD_UPDATE;
    }

    // Default to field updates for workflows without clear actions
    return this.actionTypeCategories.FIELD_UPDATE;
  }

  /**
   * Check if an action involves cross-object operations
   */
  isCrossObjectAction(action) {
    // Look for cross-object indicators
    if (action.field && action.field.includes('.')) {
      return true;
    }
    if (action.formula && action.formula.includes('.')) {
      return true;
    }
    if (action.lookupField) {
      return true;
    }
    return false;
  }

  /**
   * Prepare workflows for coalescing based on their action groups
   */
  async prepareForCoalescing(workflows, options = {}) {
    try {
      // Group workflows by action type
      const groupedResult = await this.groupWorkflowsByActionType(workflows, options);

      // Create coalescing plans for each group
      const coalescingPlans = [];

      for (const [groupKey, group] of Object.entries(groupedResult.groups)) {
        if (group.count > 1) {  // Only coalesce groups with multiple workflows
          // Calculate coalescibility evaluation
          const evaluation = this.calculateCoalescibilityScore(group.workflows);

          const plan = {
            groupType: groupKey,
            groupLabel: group.label,
            workflowCount: group.count,
            workflows: group.workflows,
            actionTypes: group.actionTypes,
            strategy: group.recommendedStrategy,
            targetFlowName: `${options.objectType || 'Object'}_${group.label.replace(/\s+/g, '_')}_Flow`,
            estimatedComplexity: this.estimateComplexity(group.workflows),
            priority: group.priority,
            percentage: group.percentage,
            // Add evaluation details
            coalescibilityScore: evaluation.score,
            routing: evaluation.routing,
            flags: evaluation.flags,
            recommendation: evaluation.recommendation,
            estimatedDMLCount: evaluation.estimatedDMLCount,
            analysis: evaluation.analysis
          };

          coalescingPlans.push(plan);
        } else if (group.count === 1) {
          // Single workflow - may still need conversion but not coalescing
          const plan = {
            groupType: groupKey,
            groupLabel: group.label,
            workflowCount: 1,
            workflows: group.workflows,
            actionTypes: group.actionTypes,
            strategy: 'direct_conversion',
            targetFlowName: `${options.objectType || 'Object'}_${group.workflows[0].name.replace(/[^a-zA-Z0-9]/g, '_')}_Flow`,
            estimatedComplexity: 'low',
            priority: group.priority,
            percentage: group.percentage
          };

          coalescingPlans.push(plan);
        }
      }

      // Sort plans by priority
      coalescingPlans.sort((a, b) => a.priority - b.priority);

      const result = {
        totalWorkflows: workflows.length,
        coalescingPlans,
        recommendations: groupedResult.recommendations || [],
        summary: this.generateSummary(coalescingPlans),
        groups: groupedResult.groups
      };

      // Save grouping results to database
      try {
        if (this.orchestrator?.store) {
          const orgId = options.orgId || 'system';
          const sessionId = options.sessionId || `wf_session_${new Date().toISOString().replace(/[:.]/g, '-')}`;
          const document = {
            timestamp: new Date().toISOString(),
            sessionId: sessionId,
            type: 'workflow_grouping',
            objectType: options.objectType || 'Object',
            inputWorkflowCount: workflows.length,
            outputGroupCount: Object.keys(groupedResult.groups).length,
            coalescingPlansGenerated: coalescingPlans.length,
            groupingResult: result,
            orgId: orgId,
            userId: options.userId || 'system'
          };

          await this.orchestrator.store.saveOrgDocument(orgId, 'workflow_grouping_results', document);
          this.logger.info('Successfully saved workflow grouping results to database');
        }
      } catch (error) {
        this.logger.warn('Failed to save grouping results to database:', error);
        // Don't fail the operation if storage fails
      }

      return result;
    } catch (error) {
      console.error('Error preparing workflows for coalescing:', error);
      throw error;
    }
  }

  /**
   * Estimate the complexity of coalescing a group of workflows
   */
  /**
   * Calculate coalescibility score (0-100) and routing recommendation
   * Based on AI-centric evaluation criteria
   */
  calculateCoalescibilityScore(workflows) {
    let score = 0;
    const flags = {
      hasRecordType: false,
      hasOwner: false,
      hasParentTargets: false,
      mixedTiming: false,
      hasMonsterFormulas: false,
      hasOrderDependencies: false,
      hasSideEffects: false
    };

    const actions = [];
    const timingTypes = new Set();
    const targetExprs = new Set();
    const fieldWrites = new Map(); // Track field writes for conflicts

    // Extract all actions and analyze patterns
    workflows.forEach(wf => {
      const wfActions = wf.actions || wf.Metadata?.actions || [];
      actions.push(...wfActions);

      // Track timing
      const hasTriggers = wf.Metadata?.workflowTimeTriggers?.length > 0;
      timingTypes.add(hasTriggers ? 'scheduled' : 'immediate');

      // Track targets
      wfActions.forEach(action => {
        if (action.type === 'FieldUpdate') {
          const target = action.targetIdExpr || '{!$Record.Id}';
          targetExprs.add(target);

          // Track RecordType/Owner
          if (action.field === 'RecordTypeId') flags.hasRecordType = true;
          if (action.field === 'OwnerId') flags.hasOwner = true;

          // Track parent targets
          if (target.includes('Parent') || target !== '{!$Record.Id}') {
            flags.hasParentTargets = true;
          }

          // Track field conflicts
          const fieldKey = `${target}:${action.field}`;
          if (!fieldWrites.has(fieldKey)) {
            fieldWrites.set(fieldKey, []);
          }
          fieldWrites.get(fieldKey).push(action);

          // Check for monster formulas
          if (action.formula && action.formula.length > 500) {
            flags.hasMonsterFormulas = true;
          }
        }

        // Check for side-effects
        if (['Alert', 'Task', 'OutboundMessage'].includes(action.type)) {
          flags.hasSideEffects = true;
        }
      });
    });

    // Detect timing mix
    flags.mixedTiming = timingTypes.size > 1;

    // Scoring logic
    // +25 same target ($Record.Id) and immediate
    if (targetExprs.size === 1 && targetExprs.has('{!$Record.Id}') && !flags.mixedTiming) {
      score += 25;
    }

    // +20 no RecordTypeId, no OwnerId
    if (!flags.hasRecordType && !flags.hasOwner) {
      score += 20;
    }

    // +15 no parent/other-object updates
    if (!flags.hasParentTargets) {
      score += 15;
    }

    // +15 no side-effects in branches (tasks/emails/OM can be parallel)
    if (!flags.hasSideEffects) {
      score += 15;
    }

    // +10 formula depth/complexity reasonable
    const complexFormulas = actions.filter(a =>
      a.formula && (a.formula.length > 500 || (a.formula.match(/IF\(/g) || []).length > 3)
    );
    if (complexFormulas.length === 0) {
      score += 10;
    }

    // +10 no conflicting field writes
    const conflicts = Array.from(fieldWrites.values()).filter(writes => writes.length > 1);
    if (conflicts.length === 0) {
      score += 10;
    }

    // -20 time-based or mixed timing
    if (flags.mixedTiming || timingTypes.has('scheduled')) {
      score -= 20;
    }

    // -20 monster formulas
    if (flags.hasMonsterFormulas) {
      score -= 20;
    }

    // -20 order-sensitive (field B references field A being set)
    // Simplified check: if we have RecordType or Owner AND other fields, likely order-sensitive
    if ((flags.hasRecordType || flags.hasOwner) && actions.length > 1) {
      flags.hasOrderDependencies = true;
      score -= 20;
    }

    // Ensure score stays in 0-100 range
    score = Math.max(0, Math.min(100, score));

    // Count action types to determine appropriate recommendations
    const actionTypeCounts = {
      FieldUpdate: 0,
      Task: 0,
      Alert: 0,
      EmailAlert: 0,
      OutboundMessage: 0
    };
    actions.forEach(a => {
      if (actionTypeCounts.hasOwnProperty(a.type)) {
        actionTypeCounts[a.type]++;
      }
    });

    const hasFieldUpdates = actionTypeCounts.FieldUpdate > 0;
    const hasTasks = actionTypeCounts.Task > 0;
    const hasAlerts = actionTypeCounts.Alert > 0 || actionTypeCounts.EmailAlert > 0;
    const hasOutbound = actionTypeCounts.OutboundMessage > 0;
    const hasSideEffectActions = hasTasks || hasAlerts || hasOutbound;

    // Routing logic with dynamic recommendations based on action types and flags
    let routing = '';
    let recommendation = '';
    let estimatedDMLCount = 1;

    if (score >= 80) {
      routing = 'Refactor';

      // Generate recommendation based on action types
      if (hasSideEffectActions && !hasFieldUpdates) {
        // Pure Tasks/Alerts - no field updates
        if (hasTasks) {
          recommendation = 'Consolidate task creation into single Flow with conditional logic';
        } else if (hasAlerts) {
          recommendation = 'Consolidate alert/email logic into single Flow with conditional sends';
        } else {
          recommendation = 'Consolidate outbound messages into single Flow';
        }
      } else if (hasFieldUpdates) {
        // Has field updates (may also have side effects)
        recommendation = 'Use variables fan-in pattern → 1 Update Records';
        if (hasSideEffectActions) {
          recommendation += ' (Tasks/Alerts execute in parallel)';
        }
      } else {
        recommendation = 'Consolidate workflows into single optimized Flow';
      }
      estimatedDMLCount = 1;

    } else if (score >= 60) {
      routing = 'Refactor_MicroSplit';

      // Check if RecordType/Owner are actually present
      const needsMicroSplit = flags.hasRecordType || flags.hasOwner;

      if (hasSideEffectActions && !hasFieldUpdates) {
        recommendation = 'Use conditional logic with execution order consideration → minimal DML';
        estimatedDMLCount = 1;
      } else if (hasFieldUpdates) {
        if (needsMicroSplit) {
          const splitFields = [];
          if (flags.hasRecordType) splitFields.push('RecordType');
          if (flags.hasOwner) splitFields.push('Owner');
          recommendation = `Use variables fan-in with micro-split (${splitFields.join('/')} first, then others) → 2 Updates max`;
        } else {
          recommendation = 'Use variables fan-in with conditional micro-split for complex criteria → 2 Updates max';
        }
        estimatedDMLCount = 2;
      } else {
        recommendation = 'Use decision-based Flow with optimized execution paths → 2 Updates max';
        estimatedDMLCount = 2;
      }

    } else {
      // Score <60: Lift pattern or careful analysis needed
      routing = 'Lift';

      if (hasSideEffectActions && !hasFieldUpdates) {
        recommendation = 'Analyze task/alert creation patterns - may require individual flows or complex conditional logic';
        estimatedDMLCount = 1;
      } else if (flags.hasMonsterFormulas) {
        recommendation = 'Use formula-lift pattern with aggressive CSE optimization (conversion fails if formulas >3900 chars after CSE)';
        estimatedDMLCount = 1;
      } else if (hasFieldUpdates) {
        recommendation = 'Use formula-lift pattern (create formula resources, then 1 Update)';
        estimatedDMLCount = 1;
      } else {
        recommendation = 'Low coalescibility - recommend individual analysis and conversion';
        estimatedDMLCount = 1;
      }
    }

    return {
      score,
      routing,
      flags,
      recommendation,
      estimatedDMLCount,
      analysis: {
        totalActions: actions.length,
        targetCount: targetExprs.size,
        timingTypes: Array.from(timingTypes),
        conflictingFields: conflicts.length,
        monsterFormulaCount: complexFormulas.length
      }
    };
  }

  estimateComplexity(workflows) {
    // Use new scoring system
    const evaluation = this.calculateCoalescibilityScore(workflows);

    if (evaluation.score >= 80) return 'low';
    if (evaluation.score >= 60) return 'medium';
    return 'high';
  }

  /**
   * Generate a summary of the coalescing plan
   */
  generateSummary(coalescingPlans) {
    const totalFlows = coalescingPlans.length;
    const totalWorkflows = coalescingPlans.reduce((sum, plan) => sum + plan.workflowCount, 0);

    const byStrategy = {};
    coalescingPlans.forEach(plan => {
      if (!byStrategy[plan.strategy]) {
        byStrategy[plan.strategy] = 0;
      }
      byStrategy[plan.strategy]++;
    });

    const byComplexity = {};
    coalescingPlans.forEach(plan => {
      const complexity = plan.estimatedComplexity || 'unknown';
      if (!byComplexity[complexity]) {
        byComplexity[complexity] = 0;
      }
      byComplexity[complexity]++;
    });

    return {
      message: `Prepared ${totalWorkflows} workflows for conversion into ${totalFlows} flows`,
      flowCount: totalFlows,
      workflowCount: totalWorkflows,
      reductionRatio: totalWorkflows > 0 ? ((1 - (totalFlows / totalWorkflows)) * 100).toFixed(1) + '%' : '0%',
      byStrategy,
      byComplexity
    };
  }

  /**
   * Execute coalescing for a specific action type group
   */
  async coalesceActionTypeGroup(groupPlan, options = {}) {
    try {
      const { orgId, userId } = options;

      // Log the coalescing attempt
      console.log(`Coalescing ${groupPlan.workflowCount} ${groupPlan.groupLabel} workflows using ${groupPlan.strategy} strategy`);

      // Call the orchestrator's coalescing function with the grouped workflows
      const coalescingResult = await this.orchestrator.processRequest({
        action: 'workflow_coalesce',
        orgId: orgId,
        userId: userId,
        body: {
          workflowIds: groupPlan.workflows.map(w => w.id),
          targetFlowName: groupPlan.targetFlowName,
          strategy: groupPlan.strategy,
          metadata: {
            groupType: groupPlan.groupType,
            groupLabel: groupPlan.groupLabel,
            estimatedComplexity: groupPlan.estimatedComplexity
          }
        }
      });

      return {
        success: true,
        groupType: groupPlan.groupType,
        groupLabel: groupPlan.groupLabel,
        flowName: groupPlan.targetFlowName,
        result: coalescingResult
      };
    } catch (error) {
      console.error(`Error coalescing ${groupPlan.groupLabel} group:`, error);
      return {
        success: false,
        groupType: groupPlan.groupType,
        groupLabel: groupPlan.groupLabel,
        error: error.message
      };
    }
  }

  /**
   * Execute all coalescing plans
   */
  async executeAllCoalescingPlans(coalescingPlans, options = {}) {
    try {
      const results = [];

      for (const plan of coalescingPlans) {
        const result = await this.coalesceActionTypeGroup(plan, options);
        results.push(result);

        // Add small delay between groups to avoid overloading
        if (plan !== coalescingPlans[coalescingPlans.length - 1]) {
          await new Promise(resolve => setTimeout(resolve, 1000));
        }
      }

      const successCount = results.filter(r => r.success).length;
      const failureCount = results.filter(r => !r.success).length;

      return {
        totalPlans: coalescingPlans.length,
        successCount,
        failureCount,
        results,
        summary: `Successfully coalesced ${successCount} of ${coalescingPlans.length} workflow groups`
      };
    } catch (error) {
      console.error('Error executing coalescing plans:', error);
      throw error;
    }
  }
}