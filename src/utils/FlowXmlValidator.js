// FlowXmlValidator.js - Smart validator and enricher for workflow-to-Flow XML
import { Logger } from './logger.js';

export class FlowXmlValidator {
  constructor() {
    this.logger = new Logger('FlowXmlValidator');
  }

  /**
   * Validate and enrich Flow XML based on workflow mapping criteria
   * @param {string} flowXml - Generated Flow XML
   * @param {object} workflowData - Original workflow data for reference
   * @returns {object} - {isValid: boolean, enrichedXml: string, issues: array}
   */
  validateAndEnrich(flowXml, workflowData) {
    this.logger.info('Starting Flow XML validation and enrichment');
    
    const issues = [];
    let enrichedXml = flowXml;
    
    try {
      // 1. Validate basic XML structure
      const structureValidation = this.validateXmlStructure(enrichedXml);
      if (!structureValidation.isValid) {
        issues.push(...structureValidation.issues);
      }
      
      // 2. Enrich missing or incorrect field mappings
      const fieldEnrichment = this.enrichFieldMappings(enrichedXml, workflowData);
      enrichedXml = fieldEnrichment.xml;
      if (fieldEnrichment.changes.length > 0) {
        this.logger.info('Applied field mapping enrichments', { changes: fieldEnrichment.changes });
        issues.push(...fieldEnrichment.changes.map(c => ({ type: 'enrichment', message: c })));
      }
      
      // 3. Validate entry criteria mapping
      const criteriaValidation = this.validateEntryCriteria(enrichedXml, workflowData);
      if (!criteriaValidation.isValid) {
        const criteriaFix = this.fixEntryCriteria(enrichedXml, workflowData);
        enrichedXml = criteriaFix.xml;
        issues.push(...criteriaFix.changes.map(c => ({ type: 'criteria_fix', message: c })));
      }
      
      // 4. Validate record update assignments
      const assignmentValidation = this.validateRecordUpdates(enrichedXml, workflowData);
      if (!assignmentValidation.isValid) {
        const assignmentFix = this.fixRecordUpdates(enrichedXml, workflowData);
        enrichedXml = assignmentFix.xml;
        issues.push(...assignmentFix.changes.map(c => ({ type: 'assignment_fix', message: c })));
      }
      
      // 5. Final validation
      const finalValidation = this.validateDeployability(enrichedXml);
      if (!finalValidation.isValid) {
        issues.push(...finalValidation.issues);
      }
      
      const isValid = issues.filter(i => i.type === 'error').length === 0;
      
      this.logger.info('Flow XML validation completed', {
        isValid,
        issueCount: issues.length,
        enrichmentsMade: issues.filter(i => i.type === 'enrichment').length
      });
      
      return {
        isValid,
        enrichedXml,
        issues,
        stats: {
          originalLength: flowXml.length,
          enrichedLength: enrichedXml.length,
          changesApplied: issues.filter(i => i.type !== 'error').length
        }
      };
      
    } catch (error) {
      this.logger.error('XML validation failed', { error: error.message });
      return {
        isValid: false,
        enrichedXml: flowXml,
        issues: [{ type: 'error', message: `Validation failed: ${error.message}` }],
        stats: { originalLength: flowXml.length, enrichedLength: flowXml.length, changesApplied: 0 }
      };
    }
  }

  /**
   * Validate basic XML structure
   */
  validateXmlStructure(xml) {
    const issues = [];
    
    // Check for required Flow elements
    const requiredElements = [
      'Flow xmlns="http://soap.sforce.com/2006/04/metadata"',
      '<apiVersion>',
      '<processType>',
      '<start>',
      '<status>'
    ];
    
    for (const element of requiredElements) {
      if (!xml.includes(element)) {
        issues.push({ type: 'error', message: `Missing required element: ${element}` });
      }
    }
    
    return { isValid: issues.length === 0, issues };
  }

  /**
   * Enrich field mappings based on workflow data
   */
  enrichFieldMappings(xml, workflowData) {
    let enrichedXml = xml;
    const changes = [];
    
    if (!workflowData) return { xml: enrichedXml, changes };
    
    // Extract mapping data from workflow
    const mappingData = this.extractMappingData(workflowData);
    
    // Replace placeholder patterns with actual data
    const replacements = [
      { pattern: /\[USE ACTUAL FIELD FROM actions\[0\]\.field\]/g, value: mappingData.updateField },
      { pattern: /\[USE ACTUAL VALUE FROM actions\[0\]\.literalValue\]/g, value: mappingData.updateValue },
      { pattern: /\[USE ACTUAL FIELD FROM criteriaItems\[0\]\.field, REMOVE OBJECT PREFIX\]/g, value: mappingData.criteriaField },
      { pattern: /\[USE ACTUAL VALUE FROM criteriaItems\[0\]\.value\]/g, value: mappingData.criteriaValue },
      { pattern: /\[USE ACTUAL OBJECT FROM TableEnumOrId\]/g, value: mappingData.objectName },
      { pattern: /\[USE ACTUAL NAME\]/g, value: mappingData.flowName }
    ];
    
    for (const replacement of replacements) {
      if (replacement.value && enrichedXml.match(replacement.pattern)) {
        enrichedXml = enrichedXml.replace(replacement.pattern, replacement.value);
        changes.push(`Replaced placeholder with ${replacement.value}`);
      }
    }
    
    return { xml: enrichedXml, changes };
  }

  /**
   * Extract mapping data from workflow JSON
   */
  extractMappingData(workflowData) {
    console.log('🔧 VALIDATOR DEBUG: Extracting mapping data from workflow:', {
      hasActions: !!workflowData.actions,
      actionsLength: workflowData.actions?.length,
      firstAction: workflowData.actions?.[0],
      field: workflowData.actions?.[0]?.field,
      literalValue: workflowData.actions?.[0]?.literalValue
    });
    
    const mapping = {
      objectName: workflowData.TableEnumOrId || 'Unknown',
      flowName: workflowData.name || 'Generated Flow',
      criteriaField: null,
      criteriaValue: null,
      updateField: null,
      updateValue: null
    };
    
    // Extract criteria data
    if (workflowData.criteriaItems && workflowData.criteriaItems.length > 0) {
      const criteria = workflowData.criteriaItems[0];
      mapping.criteriaField = criteria.field ? criteria.field.replace(/^[A-Za-z]+\./, '') : null;
      mapping.criteriaValue = criteria.value;
    } else if (workflowData.Metadata?.criteriaItems && workflowData.Metadata.criteriaItems.length > 0) {
      const criteria = workflowData.Metadata.criteriaItems[0];
      mapping.criteriaField = criteria.field ? criteria.field.replace(/^[A-Za-z]+\./, '') : null;
      mapping.criteriaValue = criteria.value;
    }
    
    // Extract action data
    if (workflowData.actions && workflowData.actions.length > 0) {
      const action = workflowData.actions[0];
      mapping.updateField = action.field;
      mapping.updateValue = action.literalValue;
    } else if (workflowData.Metadata?.actions && workflowData.Metadata.actions.length > 0) {
      const action = workflowData.Metadata.actions[0];
      mapping.updateField = action.field;
      mapping.updateValue = action.literalValue;
    }
    
    return mapping;
  }

  /**
   * Validate entry criteria mapping
   */
  validateEntryCriteria(xml, workflowData) {
    const mappingData = this.extractMappingData(workflowData);
    
    // Check if filters section has correct field and value
    const filtersMatch = xml.includes(`<field>${mappingData.criteriaField}</field>`);
    const valuesMatch = xml.includes(`<stringValue>${mappingData.criteriaValue}</stringValue>`);
    
    return { 
      isValid: filtersMatch && valuesMatch,
      issues: []
    };
  }

  /**
   * Fix entry criteria if invalid
   */
  fixEntryCriteria(xml, workflowData) {
    const mappingData = this.extractMappingData(workflowData);
    const changes = [];
    let fixedXml = xml;
    
    if (mappingData.criteriaField && mappingData.criteriaValue) {
      // Fix filter field if it's wrong
      const filterFieldRegex = /<filters>\s*<field>[^<]*<\/field>/g;
      if (filterFieldRegex.test(fixedXml) && !fixedXml.includes(`<field>${mappingData.criteriaField}</field>`)) {
        fixedXml = fixedXml.replace(filterFieldRegex, `<filters>\\n            <field>${mappingData.criteriaField}</field>`);
        changes.push(`Fixed filter field to ${mappingData.criteriaField}`);
      }
      
      // Fix filter value if it's wrong
      const filterValueRegex = /(<filters>[\s\S]*?<operator>EqualTo<\/operator>\s*<value>\s*)<stringValue>[^<]*<\/stringValue>/g;
      if (filterValueRegex.test(fixedXml) && !fixedXml.includes(`<stringValue>${mappingData.criteriaValue}</stringValue>`)) {
        fixedXml = fixedXml.replace(filterValueRegex, `$1<stringValue>${mappingData.criteriaValue}</stringValue>`);
        changes.push(`Fixed filter value to ${mappingData.criteriaValue}`);
      }
    }
    
    return { xml: fixedXml, changes };
  }

  /**
   * Validate record update assignments
   */
  validateRecordUpdates(xml, workflowData) {
    const mappingData = this.extractMappingData(workflowData);
    
    // Check if recordUpdates has correct inputAssignments
    const hasInputAssignments = xml.includes('<inputAssignments>');
    const hasCorrectField = mappingData.updateField && xml.includes(`<field>${mappingData.updateField}</field>`);
    const hasCorrectValue = mappingData.updateValue && xml.includes(`<stringValue>${mappingData.updateValue}</stringValue>`);
    
    return {
      isValid: hasInputAssignments && hasCorrectField && hasCorrectValue,
      issues: []
    };
  }

  /**
   * Fix record update assignments
   */
  fixRecordUpdates(xml, workflowData) {
    const mappingData = this.extractMappingData(workflowData);
    const changes = [];
    let fixedXml = xml;
    
    console.log('🔧 VALIDATOR FIX: Attempting to fix recordUpdates with:', {
      updateField: mappingData.updateField,
      updateValue: mappingData.updateValue,
      hasField: !!mappingData.updateField,
      hasValue: !!mappingData.updateValue
    });
    
    if (mappingData.updateField && mappingData.updateValue) {
      // Check if recordUpdates is missing inputAssignments entirely
      const recordUpdatesRegex = /<recordUpdates>[\s\S]*?<\/recordUpdates>/g;
      const recordUpdatesMatch = fixedXml.match(recordUpdatesRegex);
      
      if (recordUpdatesMatch && recordUpdatesMatch.length > 0) {
        const recordUpdate = recordUpdatesMatch[0];
        
        // If no inputAssignments, add them
        if (!recordUpdate.includes('<inputAssignments>')) {
          const inputAssignments = `
        <inputAssignments>
            <field>${mappingData.updateField}</field>
            <value>
                <stringValue>${mappingData.updateValue}</stringValue>
            </value>
        </inputAssignments>
        <inputReference>$Record</inputReference>`;
          
          // Insert before closing recordUpdates tag
          const fixedRecordUpdate = recordUpdate.replace('</recordUpdates>', `${inputAssignments}\\n    </recordUpdates>`);
          fixedXml = fixedXml.replace(recordUpdate, fixedRecordUpdate);
          changes.push(`Added missing inputAssignments: ${mappingData.updateField} = ${mappingData.updateValue}`);
        }
        // If inputAssignments exist but have wrong values, fix them
        else if (!recordUpdate.includes(`<field>${mappingData.updateField}</field>`)) {
          fixedXml = fixedXml.replace(/<field>[^<]*<\/field>/g, `<field>${mappingData.updateField}</field>`);
          changes.push(`Fixed field assignment to ${mappingData.updateField}`);
        }
      }
    }
    
    return { xml: fixedXml, changes };
  }

  /**
   * Final deployability validation
   */
  validateDeployability(xml) {
    const issues = [];
    
    // Check for common deployment blockers
    const blockers = [
      { pattern: /<recordUpdates>[\s\S]*?<filters>/, message: 'recordUpdates cannot contain filters' },
      { pattern: /<recordUpdates>[\s\S]*?<filterLogic>/, message: 'recordUpdates cannot contain filterLogic' },
      { pattern: /<recordUpdates>[\s\S]*?<object>/, message: 'recordUpdates cannot contain object element' },
    ];
    
    for (const blocker of blockers) {
      if (blocker.pattern.test(xml)) {
        issues.push({ type: 'error', message: blocker.message });
      }
    }
    
    // Check for required elements in recordUpdates
    if (xml.includes('<recordUpdates>')) {
      if (!xml.includes('<inputReference>$Record</inputReference>')) {
        issues.push({ type: 'warning', message: 'recordUpdates should include inputReference to $Record' });
      }
    }
    
    return { isValid: issues.filter(i => i.type === 'error').length === 0, issues };
  }
}