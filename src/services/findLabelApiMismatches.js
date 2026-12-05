// src/services/findLabelApiMismatches.js

import { Logger } from '../utils/logger.js';
import { ValidationError } from '../utils/errors.js';

const logger = new Logger('findLabelApiMismatches');

/**
 * Finds all mismatched custom labels vs. API names on a given object.
 * Matches: task_analyze prompt.
 */
async function getMismatchedCustomLabels(input, context) {
  const { conn } = context;
  const { objectApiName } = input;

  if (!objectApiName) {
    throw new ValidationError('Missing required input: objectApiName');
  }

  logger.info(`Auditing label/API mismatches for object: ${objectApiName}`);

  const { fields } = await conn.sobject(objectApiName).describe();

  const mismatches = fields
    .filter(f => f.name.endsWith('__c'))
    .filter(f => {
      const apiNorm = f.name.replace(/__c$/, '').replace(/_/g, '').toLowerCase();
      const labelNorm = f.label.replace(/[\s_]/g, '').toLowerCase();
      return apiNorm !== labelNorm;
    })
    .map(f => ({ apiName: f.name, label: f.label }));

  logger.debug(`Found ${mismatches.length} mismatches on ${objectApiName}`);

  return mismatches;
}

/**
 * Analyzes downstream dependency and impact of label mismatches.
 * Matches: task_analyze prompt.
 */
async function analyzeLabelMismatchImpact(input, context) {
  const { objectApiName } = input;
  logger.info(`Analyzing impact for label mismatches on ${objectApiName}`);
  // Stub — replace with logic once cache available
  return {
    objectApiName,
    impactLevel: 'medium',
    affectedAssets: ['Flow: Account_Validation', 'Report: Customer Custom Fields'],
  };
}

/**
 * Classifies severity of mismatches based on naming heuristics.
 * Matches: task_classify prompt.
 */
async function classifyMismatchSeverity(input, context) {
  const { mismatches } = input;
  logger.info(`Classifying ${mismatches?.length || 0} mismatches`);

  // Stub — real logic should analyze similarity score or criticality
  return mismatches.map(m => ({
    ...m,
    severity: 'low',
    reason: 'Minor label/API format difference',
  }));
}

/**
 * Correlates label mismatches with actual field usage.
 * Matches: task_correlate prompt.
 */
async function correlateLabelMismatchUsage(input, context) {
  const { objectApiName } = input;
  logger.info(`Correlating label usage in dependent metadata for ${objectApiName}`);
  // Stub — eventually query flows, formula fields, validation rules, etc.
  return {
    objectApiName,
    correlations: [
      { field: 'Region__c', usedIn: ['Flow: Lead Routing', 'Validation: Region Required'] },
    ],
  };
}

/**
 * Recommends standardized label updates for mismatched fields.
 * Matches: task_recommend prompt.
 */
async function recommendLabelChanges(input, context) {
  const { mismatches } = input;
  logger.info(`Generating label update recommendations for ${mismatches?.length || 0} mismatches`);

  // Stub — later can include naming rules engine
  return mismatches.map(m => ({
    apiName: m.apiName,
    oldLabel: m.label,
    suggestedLabel: m.apiName.replace(/_/g, ' ').replace(/__c$/, ''),
  }));
}

export {
  getMismatchedCustomLabels,
  analyzeLabelMismatchImpact,
  classifyMismatchSeverity,
  correlateLabelMismatchUsage,
  recommendLabelChanges,
};
