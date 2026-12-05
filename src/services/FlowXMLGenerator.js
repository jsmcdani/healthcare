/**
 * FlowXMLGenerator - Generates Salesforce Flow XML from validated IR plans
 * 
 * Converts structured Flow IR plans into deployable Flow XML using
 * deterministic mapping rules. Only processes validated plans.
 */

import { Logger } from '../utils/logger.js';
import { EventEmitter } from 'events';
import { AppError } from '../utils/errors.js';

export class FlowXMLGenerator extends EventEmitter {
  constructor() {
    super();
    this.logger = new Logger('FlowXMLGenerator');
  }

  /**
   * Generate Flow XML from a validated IR plan
   */
  async generateFromPlan(validatedPlan) {
    this.logger.info('Generating Flow XML from IR plan', {
      planName: validatedPlan.name,
      optimization: validatedPlan.optimization,
      nodeCount: validatedPlan.nodes?.length || 0
    });

    if (!validatedPlan.checklist || !this.isValidPlan(validatedPlan.checklist)) {
      throw new AppError('Cannot generate XML from invalid plan', 400, 'INVALID_PLAN');
    }

    const xml = [];

    // Flow header
    xml.push('<Flow xmlns="http://soap.sforce.com/2006/04/metadata">');
    xml.push(`    <apiVersion>${validatedPlan.apiVersion || '59.0'}</apiVersion>`);
    
    // Flow metadata
    this.addFlowMetadata(xml, validatedPlan);
    
    // Process type
    xml.push(`    <processType>${validatedPlan.processType || 'AutoLaunchedFlow'}</processType>`);

    // Variables
    if (validatedPlan.variables?.length > 0) {
      validatedPlan.variables.forEach(variable => {
        this.addVariable(xml, variable);
      });
    }

    // Action calls (email alerts, etc.)
    const actionCalls = validatedPlan.nodes?.filter(node => node.type === 'ActionCall') || [];
    actionCalls.forEach(node => {
      this.addActionCall(xml, node);
    });

    // Record operations
    const recordNodes = validatedPlan.nodes?.filter(node => 
      node.type === 'RecordUpdate' || node.type === 'RecordCreate'
    ) || [];
    recordNodes.forEach(node => {
      this.addRecordOperation(xml, node);
    });

    // Assignments (for before-save optimizations)
    const assignments = validatedPlan.nodes?.filter(node => node.type === 'Assignment') || [];
    assignments.forEach(node => {
      this.addAssignment(xml, node, validatedPlan.connectors);
    });

    // Decisions
    const decisions = validatedPlan.nodes?.filter(node => node.type === 'Decision') || [];
    decisions.forEach(node => {
      this.addDecision(xml, node, validatedPlan.connectors);
    });

    // Start element
    const startNode = validatedPlan.nodes?.find(node => node.type === 'Start');
    if (startNode) {
      this.addStart(xml, startNode, validatedPlan);
    }

    // Scheduled paths
    if (validatedPlan.scheduledPaths?.length > 0) {
      validatedPlan.scheduledPaths.forEach(path => {
        this.addScheduledPath(xml, path);
      });
    }

    // Flow status
    xml.push('    <status>Draft</status>');
    xml.push('</Flow>');

    const flowXML = xml.join('\n');
    
    this.logger.info('Flow XML generated successfully', {
      xmlLength: flowXML.length,
      elementCount: xml.length
    });

    return flowXML;
  }

  addFlowMetadata(xml, plan) {
    xml.push('    <environments>Default</environments>');
    xml.push(`    <label>${plan.label || plan.name || 'Generated Flow'}</label>`);
    xml.push(`    <interviewLabel>${plan.label || plan.name} {!$Flow.CurrentDateTime}</interviewLabel>`);
    
    // Process metadata values
    xml.push('    <processMetadataValues>');
    xml.push('        <name>BuilderType</name>');
    xml.push('        <value>');
    xml.push('            <stringValue>LightningFlowBuilder</stringValue>');
    xml.push('        </value>');
    xml.push('    </processMetadataValues>');
    
    xml.push('    <processMetadataValues>');
    xml.push('        <name>CanvasMode</name>');
    xml.push('        <value>');
    xml.push('            <stringValue>AUTO_LAYOUT_CANVAS</stringValue>');
    xml.push('        </value>');
    xml.push('    </processMetadataValues>');

    // Object type for record-triggered flows
    if (plan.recordTrigger?.object) {
      xml.push('    <processMetadataValues>');
      xml.push('        <name>ObjectType</name>');
      xml.push('        <value>');
      xml.push(`            <stringValue>${plan.recordTrigger.object}</stringValue>`);
      xml.push('        </value>');
      xml.push('    </processMetadataValues>');
    }
  }

  addVariable(xml, variable) {
    xml.push('    <variables>');
    xml.push(`        <name>${variable.name}</name>`);
    xml.push(`        <dataType>${variable.dataType || 'String'}</dataType>`);
    xml.push(`        <isCollection>${variable.isCollection || false}</isCollection>`);
    xml.push(`        <isInput>${variable.isInput || false}</isInput>`);
    xml.push(`        <isOutput>${variable.isOutput || false}</isOutput>`);
    if (variable.value) {
      xml.push('        <value>');
      this.addValue(xml, variable.value, '            ');
      xml.push('        </value>');
    }
    xml.push('    </variables>');
  }

  addActionCall(xml, node) {
    xml.push('    <actionCalls>');
    xml.push(`        <name>${node.name}</name>`);
    xml.push(`        <label>${node.label || node.name}</label>`);
    
    if (node.location) {
      xml.push(`        <locationX>${node.location.x || 50}</locationX>`);
      xml.push(`        <locationY>${node.location.y || 134}</locationY>`);
    }

    xml.push(`        <actionName>${node.actionName || node.name}</actionName>`);
    xml.push(`        <actionType>${node.actionType || 'emailAlert'}</actionType>`);
    
    if (node.flowTransactionModel) {
      xml.push(`        <flowTransactionModel>${node.flowTransactionModel}</flowTransactionModel>`);
    }

    // Input parameters
    if (node.inputParameters?.length > 0) {
      node.inputParameters.forEach(param => {
        xml.push('        <inputParameters>');
        xml.push(`            <name>${param.name}</name>`);
        xml.push('            <value>');
        this.addValue(xml, param.value, '                ');
        xml.push('            </value>');
        xml.push('        </inputParameters>');
      });
    }

    xml.push('    </actionCalls>');
  }

  addRecordOperation(xml, node) {
    const elementName = node.type === 'RecordCreate' ? 'recordCreates' : 'recordUpdates';
    
    xml.push(`    <${elementName}>`);
    xml.push(`        <name>${node.name}</name>`);
    xml.push(`        <label>${node.label || node.name}</label>`);
    
    if (node.location) {
      xml.push(`        <locationX>${node.location.x || 176}</locationX>`);
      xml.push(`        <locationY>${node.location.y || 335}</locationY>`);
    }

    // Input assignments (field updates)
    if (node.inputAssignments?.length > 0) {
      node.inputAssignments.forEach(assignment => {
        xml.push('        <inputAssignments>');
        xml.push(`            <field>${assignment.field}</field>`);
        xml.push('            <value>');
        this.addValue(xml, assignment.value, '                ');
        xml.push('            </value>');
        xml.push('        </inputAssignments>');
      });
    }

    // Legacy field updates format (for compatibility)
    if (node.fields?.length > 0) {
      node.fields.forEach(field => {
        xml.push('        <inputAssignments>');
        xml.push(`            <field>${field.name}</field>`);
        xml.push('            <value>');
        this.addValue(xml, field.value, '                ');
        xml.push('            </value>');
        xml.push('        </inputAssignments>');
      });
    }

    // Object (for RecordCreate)
    if (node.type === 'RecordCreate' && node.object) {
      xml.push(`        <object>${node.object}</object>`);
    }

    // Input reference (what record to update)
    if (node.inputReference) {
      xml.push(`        <inputReference>${node.inputReference}</inputReference>`);
    }

    xml.push(`    </${elementName}>`);
  }

  addAssignment(xml, node, connectors) {
    xml.push('    <assignments>');
    xml.push(`        <name>${node.name}</name>`);
    xml.push(`        <label>${node.label || node.name}</label>`);

    if (node.location) {
      xml.push(`        <locationX>${node.location.x || 176}</locationX>`);
      xml.push(`        <locationY>${node.location.y || 335}</locationY>`);
    }

    xml.push(`        <assignmentItems>`);
    xml.push(`            <assignToReference>${node.assignToReference}</assignToReference>`);
    xml.push(`            <operator>${node.operator || 'Assign'}</operator>`);
    xml.push('            <value>');
    this.addValue(xml, node.value, '                ');
    xml.push('            </value>');
    xml.push(`        </assignmentItems>`);

    // Add connector to next node (REQUIRED by Salesforce schema)
    const connector = connectors?.find(c => c.from === node.name);
    if (connector) {
      xml.push('        <connector>');
      xml.push(`            <targetReference>${connector.to}</targetReference>`);
      xml.push('        </connector>');
    }

    xml.push('    </assignments>');
  }

  addDecision(xml, node, connectors) {
    xml.push('    <decisions>');
    xml.push(`        <name>${node.name}</name>`);
    xml.push(`        <label>${node.label || node.name}</label>`);
    
    if (node.location) {
      xml.push(`        <locationX>${node.location.x || 200}</locationX>`);
      xml.push(`        <locationY>${node.location.y || 100}</locationY>`);
    }

    // Default connector
    const defaultConnector = connectors?.find(c => 
      c.from === node.name && (c.isDefault || c.conditionLogic === 'Default')
    );
    if (defaultConnector) {
      xml.push('        <defaultConnector>');
      xml.push(`            <targetReference>${defaultConnector.to}</targetReference>`);
      xml.push('        </defaultConnector>');
      xml.push('        <defaultConnectorLabel>Default</defaultConnectorLabel>');
    }

    // Conditional outcomes
    const conditionalConnectors = connectors?.filter(c => 
      c.from === node.name && !c.isDefault && c.conditionLogic !== 'Default'
    ) || [];

    conditionalConnectors.forEach(connector => {
      xml.push('        <rules>');
      xml.push(`            <name>${connector.name || 'Rule'}</name>`);
      xml.push(`            <conditionLogic>${connector.conditionLogic || 'and'}</conditionLogic>`);
      
      if (connector.conditions?.length > 0) {
        connector.conditions.forEach(condition => {
          xml.push('            <conditions>');
          xml.push(`                <leftValueReference>${condition.leftValueReference}</leftValueReference>`);
          xml.push(`                <operator>${condition.operator}</operator>`);
          if (condition.rightValue) {
            xml.push('                <rightValue>');
            this.addValue(xml, condition.rightValue, '                    ');
            xml.push('                </rightValue>');
          }
          xml.push('            </conditions>');
        });
      }

      xml.push('            <connector>');
      xml.push(`                <targetReference>${connector.to}</targetReference>`);
      xml.push('            </connector>');
      xml.push(`            <label>${connector.label || 'Meets Criteria'}</label>`);
      xml.push('        </rules>');
    });

    xml.push('    </decisions>');
  }

  addStart(xml, startNode, plan) {
    xml.push('    <start>');

    // CRITICAL: locationX/Y MUST come first per Salesforce schema
    // Always include coordinates (required by schema)
    const locationX = startNode?.location?.x || 50;
    const locationY = startNode?.location?.y || 0;
    xml.push(`        <locationX>${locationX}</locationX>`);
    xml.push(`        <locationY>${locationY}</locationY>`);

    // Connector to next element (only if an immediate element exists)
    const startConnector = plan.connectors?.find(c => c.from === startNode.name);
    if (startConnector) {
      xml.push('        <connector>');
      xml.push(`            <targetReference>${startConnector.to}</targetReference>`);
      xml.push('        </connector>');
    }

    // Record trigger configuration
    if (plan.recordTrigger) {
      xml.push('        <doesRequireRecordChangedToMeetCriteria>true</doesRequireRecordChangedToMeetCriteria>');

      // Filter logic and filters are added by the decision node, not start
      xml.push(`        <object>${plan.recordTrigger.object}</object>`);
      xml.push(`        <recordTriggerType>${this.mapTriggerType(plan.recordTrigger.triggerType)}</recordTriggerType>`);
      xml.push(`        <triggerType>RecordAfterSave</triggerType>`);
    }

    xml.push('    </start>');
  }

  addScheduledPath(xml, path) {
    xml.push('    <scheduledPaths>');
    xml.push(`        <name>${path.name}</name>`);
    xml.push(`        <label>${path.label || path.name}</label>`);
    
    if (path.maxBatchSize) {
      xml.push(`        <maxBatchSize>${path.maxBatchSize}</maxBatchSize>`);
    }

    xml.push('        <offsetNumber>${path.offset.value}</offsetNumber>');
    xml.push('        <offsetUnit>${path.offset.unit}</offsetUnit>');
    
    if (path.pathType) {
      xml.push(`        <pathType>${path.pathType}</pathType>`);
    }

    if (path.recordField) {
      xml.push(`        <recordField>${path.recordField}</recordField>`);
    }

    xml.push(`        <timeSource>${path.timeSource || 'RecordField'}</timeSource>`);
    
    xml.push('    </scheduledPaths>');
  }

  addValue(xml, value, indent = '        ') {
    if (value === null || value === undefined) {
      xml.push(`${indent}<elementReference>$GlobalConstant.Null</elementReference>`);
    } else if (typeof value === 'boolean') {
      xml.push(`${indent}<booleanValue>${value}</booleanValue>`);
    } else if (typeof value === 'number') {
      xml.push(`${indent}<numberValue>${value}</numberValue>`);
    } else if (typeof value === 'string') {
      // Check if it's a formula/element reference
      if (value.includes('$Record') || value.includes('$Flow') || value.includes('$Global') || 
          value.includes('+') || value.includes('-') || value.includes('*') || value.includes('/')) {
        xml.push(`${indent}<elementReference>${this.escapeXML(value)}</elementReference>`);
      } else {
        xml.push(`${indent}<stringValue>${this.escapeXML(value)}</stringValue>`);
      }
    } else if (typeof value === 'object') {
      // Handle complex value objects
      if (value.elementReference) {
        xml.push(`${indent}<elementReference>${this.escapeXML(value.elementReference)}</elementReference>`);
      } else if (value.stringValue) {
        xml.push(`${indent}<stringValue>${this.escapeXML(value.stringValue)}</stringValue>`);
      } else if (value.booleanValue !== undefined) {
        xml.push(`${indent}<booleanValue>${value.booleanValue}</booleanValue>`);
      } else if (value.numberValue !== undefined) {
        xml.push(`${indent}<numberValue>${value.numberValue}</numberValue>`);
      }
    }
  }

  mapTriggerType(triggerType) {
    const mapping = {
      'onCreate': 'Create',
      'onCreateOrUpdate': 'CreateAndUpdate',
      'onUpdate': 'Update'
    };
    return mapping[triggerType] || 'CreateAndUpdate';
  }

  escapeXML(text) {
    if (typeof text !== 'string') return text;
    return text
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  isValidPlan(checklist) {
    const requiredChecks = [
      'hasDefaultConnectorForEveryDecision',
      'noOrphanElements',
      'noDeadEnds',
      'everyRecordUpdateHasFields',
      'everyRecordUpdateHasTargetRefOrWhere',
      'namesValidAndUnique'
    ];

    return requiredChecks.every(check => checklist[check] === true);
  }
}