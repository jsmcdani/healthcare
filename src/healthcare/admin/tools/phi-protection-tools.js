/**
 * PHI Protection Tools for Healthcare Admin Agent
 *
 * HIPAA-compliant PHI detection, auditing, and masking
 */

export const phiProtectionTools = [
  {
    name: 'audit_phi_access',
    description: 'View PHI access audit logs. Shows who accessed what PHI data and when.',
    input_schema: {
      type: 'object',
      properties: {
        startDate: {
          type: 'string',
          description: 'Start date for audit range (ISO format)'
        },
        endDate: {
          type: 'string',
          description: 'End date for audit range (ISO format)'
        },
        userId: {
          type: 'string',
          description: 'Filter by specific user ID'
        },
        resourceType: {
          type: 'string',
          enum: ['Patient', 'Encounter', 'Observation', 'Field', 'ALL'],
          description: 'Type of PHI resource accessed',
          default: 'ALL'
        },
        accessType: {
          type: 'string',
          enum: ['READ', 'WRITE', 'EXPORT', 'ALL'],
          description: 'Type of access',
          default: 'ALL'
        },
        limit: {
          type: 'number',
          default: 100
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const db = orchestrator.arango?.db;
        if (!db) {
          return { success: false, error: 'Database not available' };
        }

        // Build query filters
        const filters = ["entry.category == 'PHI_ACCESS'"];
        const bindVars = {};

        if (input.startDate) {
          filters.push('entry.timestamp >= @startDate');
          bindVars.startDate = input.startDate;
        }
        if (input.endDate) {
          filters.push('entry.timestamp <= @endDate');
          bindVars.endDate = input.endDate;
        }
        if (input.userId) {
          filters.push('entry.actor == @userId');
          bindVars.userId = input.userId;
        }
        if (input.resourceType && input.resourceType !== 'ALL') {
          filters.push('entry.resourceType == @resourceType');
          bindVars.resourceType = input.resourceType;
        }
        if (input.accessType && input.accessType !== 'ALL') {
          filters.push('entry.operation == @accessType');
          bindVars.accessType = input.accessType;
        }

        const query = `
          FOR entry IN admin_audit_log
            FILTER ${filters.join(' AND ')}
            SORT entry.timestamp DESC
            LIMIT ${input.limit || 100}
            RETURN {
              timestamp: entry.timestamp,
              actor: entry.actor,
              operation: entry.operation,
              resourceType: entry.resourceType,
              resourceId: entry.resourceId,
              phiClassification: entry.metadata.phiClassification,
              ipAddress: entry.metadata.ipAddress,
              justification: entry.metadata.justification
            }
        `;

        const cursor = await db.query(query, bindVars);
        const entries = await cursor.all();

        return {
          success: true,
          auditEntries: entries,
          count: entries.length,
          filters: {
            startDate: input.startDate,
            endDate: input.endDate,
            resourceType: input.resourceType,
            accessType: input.accessType
          }
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'detect_phi_fields',
    description: 'Scan fields and detect potential PHI based on naming patterns and data characteristics.',
    input_schema: {
      type: 'object',
      properties: {
        scanScope: {
          type: 'string',
          enum: ['all', 'unclassified', 'review'],
          description: 'Which fields to scan',
          default: 'unclassified'
        },
        confidence: {
          type: 'string',
          enum: ['high', 'medium', 'low'],
          description: 'Minimum confidence level for detection',
          default: 'medium'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const cosmosClient = orchestrator.cosmosGremlinClient;
        if (!cosmosClient?.initialized) {
          return { success: false, error: 'Cosmos Gremlin client not initialized' };
        }

        // PHI detection patterns
        const phiPatterns = {
          DIRECT_IDENTIFIER: [
            /ssn|social.?security/i,
            /mrn|medical.?record/i,
            /patient.?id/i,
            /license.?number/i,
            /passport/i
          ],
          QUASI_IDENTIFIER: [
            /birth.?date|dob|date.?of.?birth/i,
            /zip.?code|postal/i,
            /age|gender|sex/i,
            /race|ethnicity/i
          ],
          SENSITIVE: [
            /diagnosis|condition/i,
            /medication|drug|prescription/i,
            /allergy/i,
            /treatment|procedure/i,
            /lab.?result|test.?result/i
          ]
        };

        // Get fields based on scope
        let scopeFilter = '';
        if (input.scanScope === 'unclassified') {
          scopeFilter = ".not(has('phiClassification'))";
        } else if (input.scanScope === 'review') {
          scopeFilter = ".has('phiClassification', 'REVIEW')";
        }

        const fields = await cosmosClient.query(`
          g.V().hasLabel('Field')${scopeFilter}
           .limit(500)
           .valueMap(true)
        `);

        // Analyze each field
        const detections = [];
        for (const field of fields) {
          const fieldName = field.apiName?.[0] || field.id;
          const fieldLabel = field.label?.[0] || fieldName;

          for (const [classification, patterns] of Object.entries(phiPatterns)) {
            for (const pattern of patterns) {
              if (pattern.test(fieldName) || pattern.test(fieldLabel)) {
                detections.push({
                  fieldId: field.id,
                  fieldName,
                  fieldLabel,
                  suggestedClassification: classification,
                  matchedPattern: pattern.toString(),
                  currentClassification: field.phiClassification?.[0] || 'NONE',
                  confidence: classification === 'DIRECT_IDENTIFIER' ? 'high' : 'medium'
                });
                break;
              }
            }
          }
        }

        // Filter by confidence
        const confidenceLevels = { high: 3, medium: 2, low: 1 };
        const minConfidence = confidenceLevels[input.confidence] || 2;
        const filtered = detections.filter(d =>
          confidenceLevels[d.confidence] >= minConfidence
        );

        return {
          success: true,
          totalFieldsScanned: fields.length,
          detectionsCount: filtered.length,
          detections: filtered,
          summary: {
            DIRECT_IDENTIFIER: filtered.filter(d => d.suggestedClassification === 'DIRECT_IDENTIFIER').length,
            QUASI_IDENTIFIER: filtered.filter(d => d.suggestedClassification === 'QUASI_IDENTIFIER').length,
            SENSITIVE: filtered.filter(d => d.suggestedClassification === 'SENSITIVE').length
          }
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'configure_phi_masking',
    description: 'Configure data masking rules for PHI fields. Requires confirmation.',
    input_schema: {
      type: 'object',
      properties: {
        fieldId: {
          type: 'string',
          description: 'Field ID to configure masking for'
        },
        maskingType: {
          type: 'string',
          enum: ['FULL', 'PARTIAL', 'HASH', 'REDACT', 'NONE'],
          description: 'Type of masking to apply'
        },
        partialMaskPattern: {
          type: 'string',
          description: 'Pattern for partial masking (e.g., "XXX-XX-####" for SSN)'
        },
        roles: {
          type: 'array',
          items: { type: 'string' },
          description: 'Roles that can see unmasked data'
        },
        confirm: {
          type: 'boolean',
          description: 'Confirm this operation',
          default: false
        }
      },
      required: ['fieldId', 'maskingType', 'confirm']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Confirmation required',
          message: `This will configure ${input.maskingType} masking for field ${input.fieldId}. Set confirm: true to proceed.`
        };
      }

      try {
        const cosmosClient = orchestrator.cosmosGremlinClient;
        if (!cosmosClient?.initialized) {
          return { success: false, error: 'Cosmos Gremlin client not initialized' };
        }

        // Update field with masking configuration
        const query = `
          g.V('${input.fieldId}')
           .property('maskingType', '${input.maskingType}')
           .property('maskingPattern', '${input.partialMaskPattern || ''}')
           .property('unmaskedRoles', '${JSON.stringify(input.roles || [])}')
           .property('maskingConfiguredAt', '${new Date().toISOString()}')
        `;

        await cosmosClient.query(query);

        // Log to audit
        if (orchestrator.adminAgent?.auditLogger) {
          await orchestrator.adminAgent.auditLogger.log({
            action: 'configure_phi_masking',
            actor: input._actor || 'system',
            resourceType: 'Field',
            resourceId: input.fieldId,
            operation: 'UPDATE',
            changes: {
              maskingType: input.maskingType,
              partialMaskPattern: input.partialMaskPattern,
              roles: input.roles
            },
            category: 'PHI_CONFIGURATION'
          });
        }

        return {
          success: true,
          fieldId: input.fieldId,
          maskingType: input.maskingType,
          message: `PHI masking configured for ${input.fieldId}`
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_phi_exposure_report',
    description: 'Generate a PHI exposure analysis report showing where PHI is used and potential risks.',
    input_schema: {
      type: 'object',
      properties: {
        includeRecommendations: {
          type: 'boolean',
          description: 'Include remediation recommendations',
          default: true
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const cosmosClient = orchestrator.cosmosGremlinClient;
        if (!cosmosClient?.initialized) {
          return { success: false, error: 'Cosmos Gremlin client not initialized' };
        }

        // Get all PHI fields
        const phiFields = await cosmosClient.query(`
          g.V().hasLabel('Field')
           .has('sensitivity', 'PHI')
           .valueMap(true)
        `);

        // Get automations accessing PHI
        const phiAccess = await cosmosClient.query(`
          g.V().hasLabel('Field')
           .has('sensitivity', 'PHI')
           .inE('READS_FIELD', 'WRITES_FIELD')
           .outV()
           .groupCount()
           .by(label)
        `);

        // Get PHI without masking
        const unmaskedPhi = phiFields.filter(f => !f.maskingType?.[0]);

        // Build report
        const report = {
          generatedAt: new Date().toISOString(),
          summary: {
            totalPhiFields: phiFields.length,
            unmaskedPhiFields: unmaskedPhi.length,
            phiByClassification: {},
            accessByAutomationType: phiAccess[0] || {}
          },
          exposures: [],
          recommendations: []
        };

        // Group by classification
        for (const field of phiFields) {
          const classification = field.phiClassification?.[0] || 'UNCLASSIFIED';
          report.summary.phiByClassification[classification] =
            (report.summary.phiByClassification[classification] || 0) + 1;
        }

        // Flag exposures
        for (const field of unmaskedPhi) {
          if (field.phiClassification?.[0] === 'DIRECT_IDENTIFIER') {
            report.exposures.push({
              severity: 'HIGH',
              fieldId: field.id,
              fieldName: field.apiName?.[0],
              issue: 'Direct identifier without masking',
              classification: field.phiClassification?.[0]
            });
          }
        }

        // Add recommendations
        if (input.includeRecommendations) {
          if (unmaskedPhi.length > 0) {
            report.recommendations.push({
              priority: 'HIGH',
              action: 'Configure masking for unprotected PHI fields',
              affectedFields: unmaskedPhi.length,
              tool: 'configure_phi_masking'
            });
          }

          const unclassifiedCount = phiFields.filter(f => !f.phiClassification?.[0]).length;
          if (unclassifiedCount > 0) {
            report.recommendations.push({
              priority: 'MEDIUM',
              action: 'Classify unclassified PHI fields',
              affectedFields: unclassifiedCount,
              tool: 'update_phi_classification'
            });
          }
        }

        return {
          success: true,
          report
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'update_phi_classification',
    description: 'Update the PHI classification level for a field. Requires confirmation.',
    input_schema: {
      type: 'object',
      properties: {
        fieldId: {
          type: 'string',
          description: 'Field ID to update'
        },
        classification: {
          type: 'string',
          enum: ['DIRECT_IDENTIFIER', 'QUASI_IDENTIFIER', 'SENSITIVE', 'NOT_PHI'],
          description: 'New PHI classification'
        },
        justification: {
          type: 'string',
          description: 'Reason for classification change'
        },
        confirm: {
          type: 'boolean',
          description: 'Confirm this operation',
          default: false
        }
      },
      required: ['fieldId', 'classification', 'justification', 'confirm']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Confirmation required',
          message: `This will classify ${input.fieldId} as ${input.classification}. Set confirm: true to proceed.`
        };
      }

      try {
        const cosmosClient = orchestrator.cosmosGremlinClient;
        if (!cosmosClient?.initialized) {
          return { success: false, error: 'Cosmos Gremlin client not initialized' };
        }

        const sensitivity = input.classification === 'NOT_PHI' ? 'PUBLIC' : 'PHI';

        const query = `
          g.V('${input.fieldId}')
           .property('phiClassification', '${input.classification}')
           .property('sensitivity', '${sensitivity}')
           .property('classificationJustification', '${input.justification}')
           .property('classifiedAt', '${new Date().toISOString()}')
           .property('classifiedBy', '${input._actor || 'system'}')
        `;

        await cosmosClient.query(query);

        // Audit log
        if (orchestrator.adminAgent?.auditLogger) {
          await orchestrator.adminAgent.auditLogger.log({
            action: 'update_phi_classification',
            actor: input._actor || 'system',
            resourceType: 'Field',
            resourceId: input.fieldId,
            operation: 'UPDATE',
            changes: {
              classification: input.classification,
              justification: input.justification
            },
            category: 'PHI_CONFIGURATION'
          });
        }

        return {
          success: true,
          fieldId: input.fieldId,
          newClassification: input.classification,
          message: `Field ${input.fieldId} classified as ${input.classification}`
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  }
];
