/**
 * FlowPlanValidator - Validates Flow IR plans and provides auto-correction patches
 * 
 * Ensures all plans meet the deterministic mapping contract requirements
 * before XML generation to prevent deployment failures.
 */

import { Logger } from '../utils/logger.js';
import { EventEmitter } from 'events';
import { AppError } from '../utils/errors.js';

export class FlowPlanValidator extends EventEmitter {
  constructor() {
    super();
    this.logger = new Logger('FlowPlanValidator');
  }

  /**
   * Validate a Flow IR plan against the mapping contract checklist
   */
  async validatePlan(plan, orgCaps = {}) {
    this.logger.info('Validating Flow IR plan', { planName: plan.name });

    const violations = [];
    const checklist = {};

    // 1. Check default connectors for every decision
    const decisionViolations = this.validateDecisionConnectors(plan);
    checklist.hasDefaultConnectorForEveryDecision = decisionViolations.length === 0;
    if (decisionViolations.length > 0) violations.push(...decisionViolations);

    // 2. Check for orphan elements
    const orphanViolations = this.validateNoOrphanElements(plan);
    checklist.noOrphanElements = orphanViolations.length === 0;
    if (orphanViolations.length > 0) violations.push(...orphanViolations);

    // 3. Check for dead ends
    const deadEndViolations = this.validateNoDeadEnds(plan);
    checklist.noDeadEnds = deadEndViolations.length === 0;
    if (deadEndViolations.length > 0) violations.push(...deadEndViolations);

    // 4. Check record updates have fields
    const fieldViolations = this.validateRecordUpdateFields(plan);
    checklist.everyRecordUpdateHasFields = fieldViolations.length === 0;
    if (fieldViolations.length > 0) violations.push(...fieldViolations);

    // 5. Check record updates have targets
    const targetViolations = this.validateRecordUpdateTargets(plan);
    checklist.everyRecordUpdateHasTargetRefOrWhere = targetViolations.length === 0;
    if (targetViolations.length > 0) violations.push(...targetViolations);

    // 6. Check scheduled paths cover time-based actions
    const scheduledViolations = this.validateScheduledPaths(plan);
    checklist.scheduledPathsCoverAllTimeBasedActions = scheduledViolations.length === 0;
    if (scheduledViolations.length > 0) violations.push(...scheduledViolations);

    // 7. Check no screen elements
    const screenViolations = this.validateNoScreenElements(plan);
    checklist.noScreenElementsInRecordTriggeredFlow = screenViolations.length === 0;
    if (screenViolations.length > 0) violations.push(...screenViolations);

    // 8. Check before/after choice validity
    const timingViolations = this.validateBeforeAfterChoice(plan);
    checklist.beforeVsAfterChoiceValid = timingViolations.length === 0;
    if (timingViolations.length > 0) violations.push(...timingViolations);

    // 9. Check email alert references
    const alertViolations = this.validateEmailAlertReferences(plan, orgCaps);
    checklist.everyReferencedEmailAlertExistsInCatalog = alertViolations.length === 0;
    if (alertViolations.length > 0) violations.push(...alertViolations);

    // 10. Check resource references
    const resourceViolations = this.validateResourceReferences(plan);
    checklist.everyResourceRefResolved = resourceViolations.length === 0;
    if (resourceViolations.length > 0) violations.push(...resourceViolations);

    // 11. Check name validity and uniqueness
    const nameViolations = this.validateNamesValidAndUnique(plan);
    checklist.namesValidAndUnique = nameViolations.length === 0;
    if (nameViolations.length > 0) violations.push(...nameViolations);

    const isValid = violations.length === 0;

    this.logger.info('Plan validation completed', {
      valid: isValid,
      violations: violations.length,
      checklistPassed: Object.values(checklist).filter(Boolean).length
    });

    return {
      valid: isValid,
      checklist,
      violations,
      patches: violations.map(v => v.patch).filter(Boolean),
      requiresLLMCorrection: violations.some(v => v.requiresLLMCorrection)
    };
  }

  validateDecisionConnectors(plan) {
    const violations = [];
    const decisions = plan.nodes?.filter(node => node.type === 'Decision') || [];

    decisions.forEach(decision => {
      const connectors = plan.connectors?.filter(c => c.from === decision.name) || [];
      const hasDefault = connectors.some(c => c.conditionLogic === 'Default' || c.isDefault);
      
      if (!hasDefault) {
        violations.push({
          type: 'MISSING_DEFAULT_CONNECTOR',
          node: decision.name,
          message: `Decision node '${decision.name}' missing default connector`,
          patch: {
            connectors: [
              ...plan.connectors,
              {
                from: decision.name,
                to: 'EndOK',
                conditionLogic: 'Default',
                isDefault: true
              }
            ]
          }
        });
      }
    });

    return violations;
  }

  validateNoOrphanElements(plan) {
    const violations = [];
    if (!plan.nodes || !plan.connectors) return violations;

    const reachableNodes = new Set();
    const startNode = plan.nodes.find(n => n.type === 'Start');
    
    if (startNode) {
      this.traverseFromNode(startNode.name, plan.connectors, reachableNodes);
    }

    plan.nodes.forEach(node => {
      if (!reachableNodes.has(node.name) && node.type !== 'Start') {
        violations.push({
          type: 'ORPHAN_ELEMENT',
          node: node.name,
          message: `Node '${node.name}' is not reachable from Start`,
          requiresLLMCorrection: true // Complex to auto-fix
        });
      }
    });

    return violations;
  }

  validateNoDeadEnds(plan) {
    const violations = [];
    if (!plan.nodes || !plan.connectors) return violations;

    plan.nodes.forEach(node => {
      const isEndNode = node.type === 'End' || node.name.startsWith('End');
      if (isEndNode) return; // End nodes are supposed to be terminal

      const outgoingConnectors = plan.connectors.filter(c => c.from === node.name);
      if (outgoingConnectors.length === 0) {
        violations.push({
          type: 'DEAD_END',
          node: node.name,
          message: `Node '${node.name}' has no outgoing connectors`,
          patch: {
            connectors: [
              ...plan.connectors,
              {
                from: node.name,
                to: 'EndOK'
              }
            ]
          }
        });
      }
    });

    return violations;
  }

  validateRecordUpdateFields(plan) {
    const violations = [];
    const recordUpdates = plan.nodes?.filter(node => 
      node.type === 'RecordUpdate' || node.type === 'Assignment'
    ) || [];

    recordUpdates.forEach(node => {
      const hasFields = node.fields?.length > 0 || 
                      node.inputAssignments?.length > 0 ||
                      node.fieldUpdates?.length > 0;

      if (!hasFields) {
        violations.push({
          type: 'EMPTY_RECORD_UPDATE',
          node: node.name,
          message: `RecordUpdate '${node.name}' has no field assignments`,
          requiresLLMCorrection: true // Need context to determine fields
        });
      }
    });

    return violations;
  }

  validateRecordUpdateTargets(plan) {
    const violations = [];
    const recordUpdates = plan.nodes?.filter(node => node.type === 'RecordUpdate') || [];

    recordUpdates.forEach(node => {
      const hasTarget = node.inputReference || node.whereClause || node.targetReference;
      
      if (!hasTarget) {
        violations.push({
          type: 'MISSING_UPDATE_TARGET',
          node: node.name,
          message: `RecordUpdate '${node.name}' missing inputReference or whereClause`,
          patch: {
            nodes: plan.nodes.map(n => 
              n.name === node.name 
                ? { ...n, inputReference: '$Record' }
                : n
            )
          }
        });
      }
    });

    return violations;
  }

  validateScheduledPaths(plan) {
    const violations = [];
    // This would check if all time-based actions are covered by scheduled paths
    // Implementation depends on how time-based actions are represented in the IR
    return violations;
  }

  validateNoScreenElements(plan) {
    const violations = [];
    const screenElements = plan.nodes?.filter(node => 
      node.type === 'Screen' || node.type === 'Wait'
    ) || [];

    screenElements.forEach(node => {
      violations.push({
        type: 'INVALID_ELEMENT_TYPE',
        node: node.name,
        message: `Screen/Wait element '${node.name}' not allowed in RecordTriggeredFlow`,
        requiresLLMCorrection: true
      });
    });

    return violations;
  }

  validateBeforeAfterChoice(plan) {
    const violations = [];
    
    if (plan.optimization === 'FAST_FIELD_UPDATES') {
      // Should only have same-record field updates
      const hasInvalidActions = plan.nodes?.some(node => 
        node.type === 'ActionCall' || 
        node.type === 'RecordCreate' ||
        (node.type === 'RecordUpdate' && node.inputReference !== '$Record')
      );

      if (hasInvalidActions) {
        violations.push({
          type: 'INVALID_OPTIMIZATION_CHOICE',
          message: 'FAST_FIELD_UPDATES chosen but plan contains actions requiring after-save',
          patch: {
            plan: {
              ...plan,
              optimization: 'ACTIONS_AND_RELATED_RECORDS',
              recordTrigger: {
                ...plan.recordTrigger,
                triggerTiming: 'afterSave'
              }
            }
          }
        });
      }
    }

    return violations;
  }

  validateEmailAlertReferences(plan, orgCaps) {
    const violations = [];
    const emailAlerts = plan.nodes?.filter(node => 
      node.type === 'ActionCall' && node.actionType === 'emailAlert'
    ) || [];

    emailAlerts.forEach(node => {
      const alertExists = orgCaps.emailAlerts?.includes(node.actionName);
      if (!alertExists) {
        violations.push({
          type: 'UNKNOWN_EMAIL_ALERT',
          node: node.name,
          message: `Email alert '${node.actionName}' not found in org capabilities`,
          requiresLLMCorrection: true
        });
      }
    });

    return violations;
  }

  validateResourceReferences(plan) {
    const violations = [];
    // This would validate all $Record, variable, and constant references
    return violations;
  }

  validateNamesValidAndUnique(plan) {
    const violations = [];
    const namePattern = /^[A-Za-z][A-Za-z0-9_]{0,79}$/;
    const usedNames = new Set();

    plan.nodes?.forEach(node => {
      if (!namePattern.test(node.name)) {
        violations.push({
          type: 'INVALID_NAME_FORMAT',
          node: node.name,
          message: `Node name '${node.name}' doesn't match required pattern`,
          patch: {
            nodes: plan.nodes.map(n => 
              n.name === node.name 
                ? { ...n, name: this.sanitizeName(node.name) }
                : n
            )
          }
        });
      }

      if (usedNames.has(node.name)) {
        violations.push({
          type: 'DUPLICATE_NAME',
          node: node.name,
          message: `Duplicate node name '${node.name}'`,
          patch: {
            nodes: plan.nodes.map((n, index) => 
              n.name === node.name && index > 0
                ? { ...n, name: `${node.name}_${index}` }
                : n
            )
          }
        });
      }

      usedNames.add(node.name);
    });

    return violations;
  }

  // Helper methods
  traverseFromNode(nodeName, connectors, visited) {
    if (visited.has(nodeName)) return;
    visited.add(nodeName);

    const outgoing = connectors.filter(c => c.from === nodeName);
    outgoing.forEach(connector => {
      this.traverseFromNode(connector.to, connectors, visited);
    });
  }

  sanitizeName(name) {
    return name
      .replace(/[^A-Za-z0-9_]/g, '_')
      .replace(/^[^A-Za-z]/, 'Node_')
      .substring(0, 80);
  }

  /**
   * Apply patches to fix validation violations
   */
  applyPatches(plan, patches) {
    this.logger.info('Applying validation patches', { patchCount: patches.length });

    let correctedPlan = { ...plan };

    patches.forEach(patch => {
      if (patch.nodes) {
        correctedPlan.nodes = patch.nodes;
      }
      if (patch.connectors) {
        correctedPlan.connectors = patch.connectors;
      }
      if (patch.plan) {
        correctedPlan = { ...correctedPlan, ...patch.plan };
      }
    });

    return correctedPlan;
  }
}