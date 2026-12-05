/**
 * Cosmos DB Gremlin Schema Tools for Healthcare Admin Agent
 *
 * Schema validation and visualization for healthcare graph database
 */

// Import for multi-database support
import CosmosGremlinClient from '../../../database/CosmosGremlinClient.js';

// Valid vertex labels for healthcare graph (Schema v2)
const VALID_VERTEX_LABELS = [
  // Core Healthcare entities
  'Patient', 'Encounter', 'Diagnosis', 'Medication', 'LabResult',
  'Procedure', 'Provider', 'Facility', 'Insurance', 'Allergy',
  'VitalSigns', 'ClinicalNote', 'Appointment',
  // v2: Care Management
  'CareGap', 'TreatmentPlan', 'CarePlanGoal',
  // v2: Medication Safety
  'DrugInteraction',
  // v2: Compliance
  'Consent',
  // v2: Patient History
  'FamilyHistory', 'ImmunizationRecord',
  // v2: Care Coordination
  'ReferralOrder',
  // Legacy/compatibility
  'Observation', 'Condition', 'Organization',
  // Metadata entities
  'Field', 'Object', 'Flow', 'ApexClass', 'ApexTrigger', 'ValidationRule',
  'Layout', 'FlexiPage', 'Report', 'Dashboard', 'FieldSet', 'ListView',
  // Compliance & policy
  'PolicyRule', 'KnowledgeEntry', 'Recipe', 'DecisionArtifact', 'AuditEntry',
  // Security
  'User', 'Profile', 'PermissionSet', 'PermissionSetGroup',
  // Schema metadata
  '_Schema'
];

// Valid edge labels for healthcare graph (Schema v2)
const VALID_EDGE_LABELS = [
  // Patient relationships
  'HAS_ENCOUNTER', 'HAS_DIAGNOSIS', 'PRESCRIBED', 'HAS_LAB_RESULT',
  'UNDERWENT', 'HAS_ALLERGY', 'HAS_VITALS', 'HAS_INSURANCE',
  'HAS_APPOINTMENT', 'HAS_NOTE',
  // Encounter relationships
  'AT_FACILITY', 'ATTENDED_BY', 'RESULTED_IN', 'INCLUDED', 'ORDERED', 'RECORDED',
  // Provider relationships
  'WORKS_AT', 'PERFORMED', 'AUTHORED',
  // Clinical relationships
  'TREATED_WITH', 'MONITORED_BY', 'CONTRAINDICATED_BY', 'REQUIRES',
  // v2: Drug interactions
  'INTERACTS_WITH', 'SUPERSEDES',
  // v2: Causal/Evidence
  'RESULTED_FROM', 'INDICATES',
  // v2: Care plans
  'ADDRESSES', 'HAS_GOAL', 'ACHIEVED_BY', 'HAS_PLAN',
  // v2: Care gaps
  'IDENTIFIED_GAP', 'CLOSES_GAP',
  // v2: Referrals
  'REFERRED_FOR', 'REFERRED_TO', 'REFERRED_BY', 'HAS_REFERRAL',
  // v2: Patient history
  'HAS_FAMILY_HISTORY', 'HAS_IMMUNIZATION', 'CONSENTED_TO',
  // v2: Temporal
  'PREVIOUS_VERSION', 'REPLACED_BY', 'EFFECTIVE_DURING',
  // Legacy/compatibility
  'HAS_OBSERVATION', 'DIAGNOSED_WITH',
  // Field access edges
  'READS_FIELD', 'WRITES_FIELD', 'DISPLAYS', 'DISPLAYS_INDIRECT',
  'VALIDATES', 'REFERENCES', 'FORMULA_DEPENDS',
  // Governance edges
  'GOVERNED_BY', 'INFORMED_BY', 'EXECUTED_VIA', 'PRODUCED',
  // Security edges
  'GRANTS_ACCESS', 'HAS_PERMISSION', 'ASSIGNED_TO',
  // Misc
  'BELONGS_TO', 'TRIGGERS_ON', 'PERFORMED_BY'
];

// PHI classifications
const PHI_CLASSIFICATIONS = [
  'DIRECT_IDENTIFIER', 'QUASI_IDENTIFIER', 'SENSITIVE', 'NOT_PHI', 'UNCLASSIFIED'
];

export const cosmosSchemaTools = [
  {
    name: 'validate_graph_schema',
    description: 'Validate the healthcare graph schema in Cosmos DB. Checks vertex labels, edge labels, required properties, and data integrity.',
    input_schema: {
      type: 'object',
      properties: {
        database: {
          type: 'string',
          enum: ['primary', 'secondary'],
          description: 'Which Gremlin database to validate. primary=8901 (healthcare-graph), secondary=8902 (healthcare-synthetic)',
          default: 'primary'
        },
        scope: {
          type: 'string',
          enum: ['all', 'vertices', 'edges', 'phi', 'relationships'],
          description: 'What to validate',
          default: 'all'
        },
        sampleSize: {
          type: 'number',
          description: 'Number of documents to sample for validation',
          default: 100
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        // Support multiple databases via alias
        const dbAlias = input.database || 'primary';
        let cosmos = orchestrator.cosmosGremlinClient;

        // If secondary requested, get/create that client
        if (dbAlias === 'secondary') {
          cosmos = CosmosGremlinClient.getClient('secondary');
          if (!cosmos.initialized) {
            await cosmos.initialize();
          }
        }

        if (!cosmos?.initialized) {
          return { success: false, error: `Cosmos Gremlin client (${dbAlias}) not initialized` };
        }

        const results = {
          validatedAt: new Date().toISOString(),
          scope: input.scope || 'all',
          vertices: null,
          edges: null,
          phi: null,
          issues: [],
          summary: {}
        };

        // Add database info to results
        results.database = dbAlias;
        results.endpoint = cosmos.config?.endpoint || 'unknown';

        // Validate vertices - use dedup + individual counts for emulator compatibility
        if (input.scope === 'all' || input.scope === 'vertices') {
          let labelCounts = {};
          try {
            // Try groupCount first
            const vertexLabels = await cosmos.query('g.V().label().groupCount()');
            labelCounts = vertexLabels[0] || {};
          } catch (e) {
            // Fallback: use dedup and count each label
            try {
              const uniqueLabels = await cosmos.query('g.V().label().dedup()');
              for (const label of (uniqueLabels || [])) {
                const countResult = await cosmos.query(`g.V().hasLabel('${label}').count()`);
                labelCounts[label] = countResult[0] || 0;
              }
            } catch (e2) {
              // Last resort: just get total count
              const totalCount = await cosmos.query('g.V().count()');
              results.vertexCountOnly = totalCount[0] || 0;
            }
          }

          const invalidLabels = Object.keys(labelCounts).filter(
            l => !VALID_VERTEX_LABELS.includes(l)
          );

          results.vertices = {
            totalCount: Object.values(labelCounts).reduce((a, b) => a + b, 0),
            labelCounts,
            validLabels: Object.keys(labelCounts).filter(l => VALID_VERTEX_LABELS.includes(l)),
            invalidLabels,
            healthStatus: invalidLabels.length === 0 ? 'healthy' : 'has_invalid_labels'
          };

          if (invalidLabels.length > 0) {
            results.issues.push({
              type: 'invalid_vertex_labels',
              labels: invalidLabels,
              severity: 'warning'
            });
          }
        }

        // Validate edges - use dedup + individual counts for emulator compatibility
        if (input.scope === 'all' || input.scope === 'edges') {
          let edgeCounts = {};
          try {
            // Try groupCount first
            const edgeLabels = await cosmos.query('g.E().label().groupCount()');
            edgeCounts = edgeLabels[0] || {};
          } catch (e) {
            // Fallback: use dedup and count each label
            try {
              const uniqueEdgeLabels = await cosmos.query('g.E().label().dedup()');
              for (const label of (uniqueEdgeLabels || [])) {
                const countResult = await cosmos.query(`g.E().hasLabel('${label}').count()`);
                edgeCounts[label] = countResult[0] || 0;
              }
            } catch (e2) {
              // Last resort: just get total count
              const totalCount = await cosmos.query('g.E().count()');
              results.edgeCountOnly = totalCount[0] || 0;
            }
          }

          const invalidEdges = Object.keys(edgeCounts).filter(
            l => !VALID_EDGE_LABELS.includes(l)
          );

          // Check for orphaned edges
          const orphanedCount = await cosmos.query(`
            g.E().where(__.outV().count().is(0).or().inV().count().is(0)).count()
          `);

          results.edges = {
            totalCount: Object.values(edgeCounts).reduce((a, b) => a + b, 0),
            labelCounts: edgeCounts,
            validLabels: Object.keys(edgeCounts).filter(l => VALID_EDGE_LABELS.includes(l)),
            invalidLabels: invalidEdges,
            orphanedCount: orphanedCount[0] || 0,
            healthStatus: invalidEdges.length === 0 && (orphanedCount[0] || 0) === 0 ? 'healthy' : 'has_issues'
          };

          if (invalidEdges.length > 0) {
            results.issues.push({
              type: 'invalid_edge_labels',
              labels: invalidEdges,
              severity: 'warning'
            });
          }
          if ((orphanedCount[0] || 0) > 0) {
            results.issues.push({
              type: 'orphaned_edges',
              count: orphanedCount[0],
              severity: 'error'
            });
          }
        }

        // Validate PHI classifications
        if (input.scope === 'all' || input.scope === 'phi') {
          const phiFields = await cosmos.query(`
            g.V().hasLabel('Field')
             .has('sensitivity', 'PHI')
             .groupCount()
             .by('phiClassification')
          `);
          const phiCounts = phiFields[0] || {};

          const unclassifiedCount = await cosmos.query(`
            g.V().hasLabel('Field')
             .has('sensitivity', 'PHI')
             .not(has('phiClassification'))
             .count()
          `);

          const invalidClassifications = Object.keys(phiCounts).filter(
            c => !PHI_CLASSIFICATIONS.includes(c)
          );

          results.phi = {
            totalPhiFields: Object.values(phiCounts).reduce((a, b) => a + b, 0),
            byClassification: phiCounts,
            unclassified: unclassifiedCount[0] || 0,
            invalidClassifications,
            healthStatus: invalidClassifications.length === 0 && (unclassifiedCount[0] || 0) === 0
              ? 'healthy' : 'needs_attention'
          };

          if ((unclassifiedCount[0] || 0) > 0) {
            results.issues.push({
              type: 'unclassified_phi',
              count: unclassifiedCount[0],
              severity: 'warning',
              recommendation: 'Use detect_phi_fields to classify'
            });
          }
        }

        // Validate relationships (foreign key integrity)
        if (input.scope === 'all' || input.scope === 'relationships') {
          const relChecks = await cosmos.query(`
            g.V().hasLabel('Field')
             .has('sensitivity', 'PHI')
             .inE('READS_FIELD', 'WRITES_FIELD')
             .outV()
             .hasLabel('Flow', 'ApexClass', 'ValidationRule')
             .count()
          `);

          results.relationships = {
            phiAccessPaths: relChecks[0] || 0,
            status: 'validated'
          };
        }

        // Summary
        results.summary = {
          totalVertices: results.vertices?.totalCount || 0,
          totalEdges: results.edges?.totalCount || 0,
          totalIssues: results.issues.length,
          errorCount: results.issues.filter(i => i.severity === 'error').length,
          warningCount: results.issues.filter(i => i.severity === 'warning').length,
          overallHealth: results.issues.filter(i => i.severity === 'error').length === 0
            ? (results.issues.length === 0 ? 'healthy' : 'minor_issues')
            : 'needs_attention'
        };

        return { success: true, ...results };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_schema_definition',
    description: 'Get the expected schema definition for the healthcare graph, including vertex labels, edge labels, required properties, and PHI classifications.',
    input_schema: {
      type: 'object',
      properties: {
        format: {
          type: 'string',
          enum: ['summary', 'detailed', 'mermaid'],
          description: 'Output format',
          default: 'summary'
        }
      }
    },
    handler: async (orchestrator, input) => {
      const schema = {
        version: '1.0.0',
        database: 'Cosmos DB Gremlin',
        description: 'Healthcare Intelligence Graph Schema',

        vertexLabels: {
          healthcare: {
            Patient: { pk: 'id', required: ['mrn', 'name'], phi: true },
            Encounter: { pk: 'id', required: ['type', 'date'], phi: true },
            Observation: { pk: 'id', required: ['code', 'value'], phi: true },
            Medication: { pk: 'id', required: ['name', 'dosage'], phi: false },
            Condition: { pk: 'id', required: ['code', 'name'], phi: true },
            Procedure: { pk: 'id', required: ['code', 'date'], phi: true },
            Provider: { pk: 'id', required: ['name', 'npi'], phi: false },
            Organization: { pk: 'id', required: ['name'], phi: false }
          },
          metadata: {
            Field: { pk: 'id', required: ['apiName', 'type'], phiProperty: 'sensitivity' },
            Object: { pk: 'id', required: ['apiName', 'label'] },
            Flow: { pk: 'id', required: ['fullName', 'status'] },
            ApexClass: { pk: 'id', required: ['name', 'apiVersion'] },
            ValidationRule: { pk: 'id', required: ['fullName', 'active'] },
            Layout: { pk: 'id', required: ['fullName'] },
            Report: { pk: 'id', required: ['fullName'] }
          },
          governance: {
            PolicyRule: { pk: 'id', required: ['name', 'condition', 'action'] },
            KnowledgeEntry: { pk: 'id', required: ['title', 'category'] },
            Recipe: { pk: 'id', required: ['name', 'steps'] },
            AuditEntry: { pk: 'id', required: ['timestamp', 'actor', 'action'] }
          }
        },

        edgeLabels: {
          fieldAccess: ['READS_FIELD', 'WRITES_FIELD', 'DISPLAYS', 'VALIDATES', 'REFERENCES'],
          clinical: ['HAS_ENCOUNTER', 'HAS_OBSERVATION', 'PRESCRIBED', 'DIAGNOSED_WITH', 'PERFORMED_BY'],
          governance: ['GOVERNED_BY', 'INFORMED_BY', 'EXECUTED_VIA'],
          security: ['GRANTS_ACCESS', 'HAS_PERMISSION', 'ASSIGNED_TO']
        },

        phiClassifications: PHI_CLASSIFICATIONS,

        constraints: [
          'All vertices must have pk (partition key) property',
          'PHI vertices must have sensitivity property',
          'Edges must have valid source and target vertices',
          'PHI-classified fields should have phiClassification property'
        ]
      };

      if (input.format === 'mermaid') {
        // Generate Mermaid diagram
        const mermaid = generateMermaidDiagram(schema);
        return { success: true, format: 'mermaid', diagram: mermaid, schema };
      }

      if (input.format === 'detailed') {
        return { success: true, format: 'detailed', schema };
      }

      // Summary format
      return {
        success: true,
        format: 'summary',
        vertexLabelCount: VALID_VERTEX_LABELS.length,
        edgeLabelCount: VALID_EDGE_LABELS.length,
        phiClassificationCount: PHI_CLASSIFICATIONS.length,
        categories: {
          healthcare: Object.keys(schema.vertexLabels.healthcare),
          metadata: Object.keys(schema.vertexLabels.metadata),
          governance: Object.keys(schema.vertexLabels.governance)
        },
        edgeCategories: Object.keys(schema.edgeLabels)
      };
    }
  },

  {
    name: 'visualize_schema',
    description: 'Generate a visual representation of the graph schema. Returns Mermaid diagram, ASCII art, or JSON structure for rendering.',
    input_schema: {
      type: 'object',
      properties: {
        database: {
          type: 'string',
          enum: ['primary', 'secondary'],
          description: 'Which Gremlin database to visualize. primary=8901, secondary=8902',
          default: 'primary'
        },
        format: {
          type: 'string',
          enum: ['mermaid', 'ascii', 'json', 'd3'],
          description: 'Visualization format',
          default: 'mermaid'
        },
        scope: {
          type: 'string',
          enum: ['all', 'healthcare', 'metadata', 'phi', 'security'],
          description: 'Which part of schema to visualize',
          default: 'all'
        },
        includeStats: {
          type: 'boolean',
          description: 'Include current vertex/edge counts in visualization',
          default: true
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        // Support multiple databases via alias
        const dbAlias = input.database || 'primary';
        let cosmos = orchestrator.cosmosGremlinClient;

        // If secondary requested, get/create that client
        if (dbAlias === 'secondary') {
          cosmos = CosmosGremlinClient.getClient('secondary');
          if (!cosmos.initialized) {
            await cosmos.initialize();
          }
        }

        let stats = null;
        let actualLabels = null;

        if (cosmos?.initialized) {
          try {
            stats = await cosmos.getStats();

            // Get actual labels - query directly if getStats didn't return them
            let vertexLabelCounts = stats.vertexLabels || {};
            let edgeLabelCounts = stats.edgeLabels || {};

            // If labels are empty, query them directly using dedup (more compatible)
            if (Object.keys(vertexLabelCounts).length === 0) {
              try {
                // Get unique labels first
                const uniqueLabels = await cosmos.query('g.V().label().dedup()');
                // Then count each label
                for (const label of (uniqueLabels || [])) {
                  try {
                    const countResult = await cosmos.query(`g.V().hasLabel('${label}').count()`);
                    vertexLabelCounts[label] = countResult[0] || 0;
                  } catch (countErr) {
                    vertexLabelCounts[label] = 0;
                  }
                }
              } catch (e) {
                console.log('Could not enumerate vertex labels:', e.message);
              }
            }

            if (Object.keys(edgeLabelCounts).length === 0) {
              try {
                // Get unique edge labels first
                const uniqueEdgeLabels = await cosmos.query('g.E().label().dedup()');
                // Then count each label
                for (const label of (uniqueEdgeLabels || [])) {
                  try {
                    const countResult = await cosmos.query(`g.E().hasLabel('${label}').count()`);
                    edgeLabelCounts[label] = countResult[0] || 0;
                  } catch (countErr) {
                    edgeLabelCounts[label] = 0;
                  }
                }
              } catch (e) {
                console.log('Could not enumerate edge labels:', e.message);
              }
            }

            actualLabels = {
              vertices: Object.keys(vertexLabelCounts),
              edges: Object.keys(edgeLabelCounts),
              vertexCounts: vertexLabelCounts,
              edgeCounts: edgeLabelCounts
            };
          } catch (e) {
            console.log('Stats error:', e.message);
          }
        }

        if (input.format === 'mermaid') {
          const diagram = generateMermaidSchemaVisualization(input.scope, stats, actualLabels);
          const usingActual = actualLabels && actualLabels.vertices && actualLabels.vertices.length > 0;
          return {
            success: true,
            format: 'mermaid',
            visualization: diagram,
            usage: 'Paste into https://mermaid.live or any Mermaid renderer',
            dataSource: usingActual ? 'ACTUAL DATABASE' : 'EXPECTED SCHEMA (no labels found)',
            stats,
            actualLabels,
            debug: {
              hasActualLabels: !!actualLabels,
              vertexCount: actualLabels?.vertices?.length || 0,
              edgeCount: actualLabels?.edges?.length || 0,
              vertexLabels: actualLabels?.vertices || [],
              edgeLabels: actualLabels?.edges || []
            }
          };
        }

        if (input.format === 'ascii') {
          const ascii = generateAsciiSchemaVisualization(input.scope, stats, actualLabels);
          return {
            success: true,
            format: 'ascii',
            visualization: ascii,
            stats,
            actualLabels
          };
        }

        if (input.format === 'd3') {
          const d3Data = generateD3SchemaData(input.scope, stats, actualLabels);
          return {
            success: true,
            format: 'd3',
            visualization: d3Data,
            nodes: d3Data.nodes,
            links: d3Data.links,
            usage: 'Use with D3.js force-directed graph',
            stats,
            actualLabels
          };
        }

        // JSON format
        return {
          success: true,
          format: 'json',
          visualization: {
            expected: {
              vertices: VALID_VERTEX_LABELS,
              edges: VALID_EDGE_LABELS
            },
            actual: actualLabels,
            relationships: getSchemaRelationships(input.scope)
          },
          stats,
          actualLabels
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'compare_schema_versions',
    description: 'Compare current graph schema against a baseline or expected schema. Identifies added, removed, and modified elements.',
    input_schema: {
      type: 'object',
      properties: {
        database: {
          type: 'string',
          enum: ['primary', 'secondary'],
          description: 'Which Gremlin database to compare. primary=8901, secondary=8902',
          default: 'primary'
        },
        baselineVersion: {
          type: 'string',
          description: 'Baseline version to compare against (or "expected" for schema definition)',
          default: 'expected'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const dbAlias = input.database || 'primary';
        let cosmos = orchestrator.cosmosGremlinClient;

        if (dbAlias === 'secondary') {
          cosmos = CosmosGremlinClient.getClient('secondary');
          if (!cosmos.initialized) {
            await cosmos.initialize();
          }
        }

        if (!cosmos?.initialized) {
          return { success: false, error: `Cosmos Gremlin client (${dbAlias}) not initialized` };
        }

        // Get current schema from database
        const currentVertexLabels = await cosmos.query('g.V().label().dedup()');
        const currentEdgeLabels = await cosmos.query('g.E().label().dedup()');

        const current = {
          vertices: currentVertexLabels,
          edges: currentEdgeLabels
        };

        const expected = {
          vertices: VALID_VERTEX_LABELS,
          edges: VALID_EDGE_LABELS
        };

        // Compare
        const comparison = {
          vertices: {
            expected: expected.vertices.length,
            actual: current.vertices.length,
            added: current.vertices.filter(v => !expected.vertices.includes(v)),
            missing: expected.vertices.filter(v => !current.vertices.includes(v)),
            matching: current.vertices.filter(v => expected.vertices.includes(v))
          },
          edges: {
            expected: expected.edges.length,
            actual: current.edges.length,
            added: current.edges.filter(e => !expected.edges.includes(e)),
            missing: expected.edges.filter(e => !current.edges.includes(e)),
            matching: current.edges.filter(e => expected.edges.includes(e))
          }
        };

        comparison.summary = {
          vertexMatch: comparison.vertices.added.length === 0 && comparison.vertices.missing.length === 0,
          edgeMatch: comparison.edges.added.length === 0 && comparison.edges.missing.length === 0,
          overallMatch: comparison.vertices.added.length === 0 &&
                        comparison.vertices.missing.length === 0 &&
                        comparison.edges.added.length === 0 &&
                        comparison.edges.missing.length === 0,
          drift: comparison.vertices.added.length + comparison.vertices.missing.length +
                 comparison.edges.added.length + comparison.edges.missing.length
        };

        return {
          success: true,
          baselineVersion: input.baselineVersion,
          comparison,
          recommendations: generateSchemaRecommendations(comparison)
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  }
];

// Helper functions

function generateMermaidDiagram(schema) {
  let mermaid = 'erDiagram\n';

  // Healthcare entities
  mermaid += '    %% Healthcare Entities\n';
  for (const [entity, props] of Object.entries(schema.vertexLabels.healthcare)) {
    mermaid += `    ${entity} {\n`;
    mermaid += `        string id PK\n`;
    for (const req of props.required || []) {
      mermaid += `        string ${req}\n`;
    }
    if (props.phi) mermaid += `        boolean isPHI\n`;
    mermaid += `    }\n`;
  }

  // Relationships
  mermaid += '\n    %% Relationships\n';
  mermaid += '    Patient ||--o{ Encounter : "HAS_ENCOUNTER"\n';
  mermaid += '    Encounter ||--o{ Observation : "HAS_OBSERVATION"\n';
  mermaid += '    Patient ||--o{ Condition : "DIAGNOSED_WITH"\n';
  mermaid += '    Patient ||--o{ Medication : "PRESCRIBED"\n';

  return mermaid;
}

function generateMermaidSchemaVisualization(scope, stats, actualLabels) {
  let mermaid = 'flowchart TB\n';

  // Use actual labels from database if available
  if (actualLabels && actualLabels.vertices.length > 0) {
    // Group actual labels by type
    const healthcareLabels = ['Patient', 'Encounter', 'Observation', 'Medication', 'Condition', 'Procedure', 'Provider', 'Organization', 'Facility', 'VitalSigns', 'Diagnosis', 'LabResult'];
    const metadataLabels = ['Field', 'Object', 'Flow', 'ApexClass', 'ValidationRule', 'Layout'];
    const governanceLabels = ['PolicyRule', 'AuditEntry', 'User', 'Profile'];

    const foundHealthcare = actualLabels.vertices.filter(v => healthcareLabels.includes(v));
    const foundMetadata = actualLabels.vertices.filter(v => metadataLabels.includes(v));
    const foundGovernance = actualLabels.vertices.filter(v => governanceLabels.includes(v));
    const foundOther = actualLabels.vertices.filter(v =>
      !healthcareLabels.includes(v) && !metadataLabels.includes(v) && !governanceLabels.includes(v)
    );

    // Healthcare entities from actual data
    if (foundHealthcare.length > 0) {
      mermaid += '    subgraph Healthcare["Healthcare Entities (Actual)"]\n';
      for (const label of foundHealthcare) {
        const count = actualLabels.vertexCounts[label] || 0;
        const isPhi = ['Patient', 'Encounter', 'Observation', 'Condition', 'VitalSigns', 'Diagnosis', 'LabResult'].includes(label);
        mermaid += `        ${label}(["${label} (${count})"])${isPhi ? ':::phi' : ''}\n`;
      }
      mermaid += '    end\n\n';
    }

    // Other/custom entities
    if (foundOther.length > 0) {
      mermaid += '    subgraph Custom["Custom/Other Entities"]\n';
      for (const label of foundOther) {
        const count = actualLabels.vertexCounts[label] || 0;
        mermaid += `        ${label.replace(/[^a-zA-Z0-9]/g, '_')}(["${label} (${count})"])\n`;
      }
      mermaid += '    end\n\n';
    }

    // Edge relationships from actual data
    if (actualLabels.edges.length > 0) {
      mermaid += '    %% Actual Relationships in Database\n';
      for (const edge of actualLabels.edges) {
        const count = actualLabels.edgeCounts[edge] || 0;
        // Generate sample relationships based on edge type
        if (edge === 'HAS_ENCOUNTER') mermaid += `    Patient -->|"${edge} (${count})"| Encounter\n`;
        else if (edge === 'HAS_VITALS') mermaid += `    Encounter -->|"${edge} (${count})"| VitalSigns\n`;
        else if (edge === 'HAS_DIAGNOSIS') mermaid += `    Encounter -->|"${edge} (${count})"| Diagnosis\n`;
        else if (edge === 'HAS_LAB_RESULT') mermaid += `    Encounter -->|"${edge} (${count})"| LabResult\n`;
        else if (edge === 'PRESCRIBED') mermaid += `    Provider -->|"${edge} (${count})"| Medication\n`;
        else if (edge === 'WORKS_AT') mermaid += `    Provider -->|"${edge} (${count})"| Facility\n`;
        else if (edge === 'ATTENDED_BY') mermaid += `    Encounter -->|"${edge} (${count})"| Provider\n`;
      }
      mermaid += '\n';
    }

  } else {
    // Fallback to expected schema
    mermaid += '    subgraph Healthcare["Healthcare Entities (Expected)"]\n';
    mermaid += '        Patient([Patient]):::phi\n';
    mermaid += '        Encounter([Encounter]):::phi\n';
    mermaid += '        Observation([Observation]):::phi\n';
    mermaid += '        Medication([Medication])\n';
    mermaid += '        Condition([Condition]):::phi\n';
    mermaid += '    end\n\n';

    mermaid += '    %% Expected Relationships\n';
    mermaid += '    Patient -->|HAS_ENCOUNTER| Encounter\n';
    mermaid += '    Encounter -->|HAS_OBSERVATION| Observation\n';
    mermaid += '    Patient -->|DIAGNOSED_WITH| Condition\n';
    mermaid += '    Patient -->|PRESCRIBED| Medication\n\n';
  }

  mermaid += '    classDef phi fill:#ff6b6b,stroke:#c92a2a,color:white\n';

  // Add stats summary
  if (stats) {
    mermaid += `\n    %% Database Stats: ${stats.vertices} vertices, ${stats.edges} edges\n`;
  }

  return mermaid;
}

function generateAsciiSchemaVisualization(scope, stats, actualLabels) {
  let ascii = '';

  if (actualLabels && actualLabels.vertices.length > 0) {
    // Dynamic ASCII based on actual data
    ascii = `
╔══════════════════════════════════════════════════════════════════════════╗
║                    HEALTHCARE GRAPH - LIVE DATA                          ║
╠══════════════════════════════════════════════════════════════════════════╣
║                                                                          ║
║  VERTEX LABELS (${actualLabels.vertices.length} types):                                            ║
║  ┌────────────────────────────────────────────────────────────────────┐  ║
`;
    for (const label of actualLabels.vertices) {
      const count = actualLabels.vertexCounts[label] || 0;
      const isPhi = ['Patient', 'Encounter', 'VitalSigns', 'Diagnosis', 'LabResult', 'Condition'].includes(label);
      const phiTag = isPhi ? ' [PHI]' : '';
      ascii += `║  │  ${(label + phiTag).padEnd(25)} : ${String(count).padStart(6)} vertices                  │  ║\n`;
    }
    ascii += `║  └────────────────────────────────────────────────────────────────────┘  ║
║                                                                          ║
║  EDGE LABELS (${actualLabels.edges.length} types):                                               ║
║  ┌────────────────────────────────────────────────────────────────────┐  ║
`;
    for (const label of actualLabels.edges) {
      const count = actualLabels.edgeCounts[label] || 0;
      ascii += `║  │  ${label.padEnd(25)} : ${String(count).padStart(6)} edges                     │  ║\n`;
    }
    ascii += `║  └────────────────────────────────────────────────────────────────────┘  ║
║                                                                          ║`;

  } else {
    // Static expected schema
    ascii = `
╔══════════════════════════════════════════════════════════════════════╗
║               HEALTHCARE GRAPH SCHEMA (Expected)                      ║
╠══════════════════════════════════════════════════════════════════════╣
║                                                                       ║
║  ┌─────────────────────────────────────────────────────────────┐     ║
║  │                   HEALTHCARE ENTITIES                        │     ║
║  │  ┌──────────┐    ┌───────────┐    ┌─────────────┐          │     ║
║  │  │ Patient  │───▶│ Encounter │───▶│ Observation │          │     ║
║  │  │  (PHI)   │    │   (PHI)   │    │    (PHI)    │          │     ║
║  │  └────┬─────┘    └───────────┘    └─────────────┘          │     ║
║  │       │                                                      │     ║
║  │       ├──────────▶ ┌───────────┐                            │     ║
║  │       │            │ Condition │                            │     ║
║  │       │            │   (PHI)   │                            │     ║
║  │       │            └───────────┘                            │     ║
║  │       │                                                      │     ║
║  │       └──────────▶ ┌────────────┐                           │     ║
║  │                    │ Medication │                           │     ║
║  │                    └────────────┘                           │     ║
║  └─────────────────────────────────────────────────────────────┘     ║
║                                                                       ║`;
  }

  if (stats) {
    ascii += `
║                                                                          ║
║  TOTALS: ${String(stats.vertices).padEnd(6)} vertices, ${String(stats.edges).padEnd(6)} edges                            ║`;
  }

  ascii += `
╚══════════════════════════════════════════════════════════════════════════╝`;

  return ascii;
}

function generateD3SchemaData(scope, stats, actualLabels) {
  const phiLabels = ['Patient', 'Encounter', 'VitalSigns', 'Diagnosis', 'LabResult', 'Condition', 'Observation'];
  const healthcareLabels = ['Patient', 'Encounter', 'Observation', 'Medication', 'Condition', 'Procedure', 'Provider', 'Organization', 'Facility', 'VitalSigns', 'Diagnosis', 'LabResult'];

  let nodes = [];
  let links = [];

  if (actualLabels && actualLabels.vertices.length > 0) {
    // Generate nodes from actual data
    for (const label of actualLabels.vertices) {
      const count = actualLabels.vertexCounts[label] || 0;
      let group = 'other';
      if (healthcareLabels.includes(label)) group = 'healthcare';

      nodes.push({
        id: label,
        group,
        phi: phiLabels.includes(label),
        count
      });
    }

    // Generate links from actual edge data
    const edgeRelationships = {
      'HAS_ENCOUNTER': { source: 'Patient', target: 'Encounter' },
      'HAS_VITALS': { source: 'Encounter', target: 'VitalSigns' },
      'HAS_DIAGNOSIS': { source: 'Encounter', target: 'Diagnosis' },
      'HAS_LAB_RESULT': { source: 'Encounter', target: 'LabResult' },
      'PRESCRIBED': { source: 'Provider', target: 'Medication' },
      'WORKS_AT': { source: 'Provider', target: 'Facility' },
      'ATTENDED_BY': { source: 'Encounter', target: 'Provider' },
      'RECORDED': { source: 'Provider', target: 'VitalSigns' },
      'ORDERED': { source: 'Provider', target: 'LabResult' },
      'TREATED_WITH': { source: 'Diagnosis', target: 'Medication' },
      'RESULTED_IN': { source: 'Encounter', target: 'Diagnosis' }
    };

    for (const edge of actualLabels.edges) {
      const count = actualLabels.edgeCounts[edge] || 0;
      const rel = edgeRelationships[edge];
      if (rel) {
        links.push({
          source: rel.source,
          target: rel.target,
          label: edge,
          count
        });
      }
    }
  } else {
    // Fallback to expected schema
    nodes = [
      { id: 'Patient', group: 'healthcare', phi: true },
      { id: 'Encounter', group: 'healthcare', phi: true },
      { id: 'Observation', group: 'healthcare', phi: true },
      { id: 'Medication', group: 'healthcare', phi: false },
      { id: 'Condition', group: 'healthcare', phi: true },
      { id: 'Field', group: 'metadata', phi: false },
      { id: 'Object', group: 'metadata', phi: false },
      { id: 'Flow', group: 'metadata', phi: false },
      { id: 'PolicyRule', group: 'governance', phi: false },
      { id: 'AuditEntry', group: 'governance', phi: false }
    ];

    links = [
      { source: 'Patient', target: 'Encounter', label: 'HAS_ENCOUNTER' },
      { source: 'Encounter', target: 'Observation', label: 'HAS_OBSERVATION' },
      { source: 'Patient', target: 'Condition', label: 'DIAGNOSED_WITH' },
      { source: 'Patient', target: 'Medication', label: 'PRESCRIBED' },
      { source: 'Flow', target: 'Field', label: 'READS_FIELD' },
      { source: 'Field', target: 'PolicyRule', label: 'GOVERNED_BY' }
    ];
  }

  return { nodes, links };
}

function getSchemaRelationships(scope) {
  return {
    healthcare: [
      { from: 'Patient', to: 'Encounter', via: 'HAS_ENCOUNTER' },
      { from: 'Encounter', to: 'Observation', via: 'HAS_OBSERVATION' },
      { from: 'Patient', to: 'Condition', via: 'DIAGNOSED_WITH' },
      { from: 'Patient', to: 'Medication', via: 'PRESCRIBED' }
    ],
    metadata: [
      { from: 'Flow', to: 'Field', via: 'READS_FIELD' },
      { from: 'Flow', to: 'Field', via: 'WRITES_FIELD' },
      { from: 'ApexClass', to: 'Field', via: 'REFERENCES' },
      { from: 'ValidationRule', to: 'Field', via: 'VALIDATES' }
    ],
    governance: [
      { from: 'Field', to: 'PolicyRule', via: 'GOVERNED_BY' }
    ]
  };
}

function generateSchemaRecommendations(comparison) {
  const recommendations = [];

  if (comparison.vertices.added.length > 0) {
    recommendations.push({
      type: 'vertex_drift',
      message: `${comparison.vertices.added.length} unexpected vertex labels found`,
      action: 'Review and either add to schema definition or remove from database',
      labels: comparison.vertices.added
    });
  }

  if (comparison.vertices.missing.length > 0) {
    recommendations.push({
      type: 'missing_vertices',
      message: `${comparison.vertices.missing.length} expected vertex labels not found`,
      action: 'Verify data ingestion or update schema expectations',
      labels: comparison.vertices.missing
    });
  }

  if (comparison.edges.added.length > 0) {
    recommendations.push({
      type: 'edge_drift',
      message: `${comparison.edges.added.length} unexpected edge labels found`,
      action: 'Review edge creation logic',
      labels: comparison.edges.added
    });
  }

  if (recommendations.length === 0) {
    recommendations.push({
      type: 'healthy',
      message: 'Schema matches expected definition',
      action: 'No action required'
    });
  }

  return recommendations;
}

// ============================================================================
// DATA MANAGEMENT TOOLS (v2)
// ============================================================================

const dataManagementTools = [
  {
    name: 'load_synthetic_data',
    description: 'Load synthetic healthcare data for testing. Creates sample patients, diagnoses, medications, care gaps, treatment plans, and other v2 schema entities.',
    input_schema: {
      type: 'object',
      properties: {
        database: {
          type: 'string',
          enum: ['primary', 'secondary'],
          description: 'Which Gremlin database to load data into. primary=8901, secondary=8902',
          default: 'secondary'
        },
        dataSet: {
          type: 'string',
          enum: ['minimal', 'standard', 'full'],
          description: 'Data set size: minimal (2 patients), standard (5 patients), full (10+ patients)',
          default: 'standard'
        },
        includeV2Entities: {
          type: 'boolean',
          description: 'Include v2 schema entities (CareGap, TreatmentPlan, Consent, etc.)',
          default: true
        },
        clearExisting: {
          type: 'boolean',
          description: 'Clear existing data before loading',
          default: false
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const dbAlias = input.database || 'secondary';
        let cosmos = orchestrator.cosmosGremlinClient;

        if (dbAlias === 'secondary') {
          cosmos = CosmosGremlinClient.getClient('secondary');
          if (!cosmos.initialized) {
            await cosmos.initialize();
          }
        }

        if (!cosmos?.initialized) {
          return { success: false, error: `Cosmos Gremlin client (${dbAlias}) not initialized` };
        }

        const stats = { vertices: 0, edges: 0, errors: [] };

        // Clear if requested
        if (input.clearExisting) {
          await cosmos.query('g.V().drop()');
          console.log('Cleared existing data');
        }

        // Sample patients based on data set size
        const patientCount = input.dataSet === 'minimal' ? 2 : (input.dataSet === 'full' ? 10 : 5);

        const samplePatients = [
          { id: 'P001', patientId: 'P001', firstName: 'John', lastName: 'Smith', dateOfBirth: '1966-03-15', gender: 'Male', age: 58 },
          { id: 'P002', patientId: 'P002', firstName: 'Maria', lastName: 'Garcia', dateOfBirth: '1975-08-22', gender: 'Female', age: 49 },
          { id: 'P003', patientId: 'P003', firstName: 'Robert', lastName: 'Johnson', dateOfBirth: '1958-11-30', gender: 'Male', age: 66 },
          { id: 'P004', patientId: 'P004', firstName: 'Susan', lastName: 'Williams', dateOfBirth: '1970-05-10', gender: 'Female', age: 54 },
          { id: 'P005', patientId: 'P005', firstName: 'James', lastName: 'Brown', dateOfBirth: '1962-09-05', gender: 'Male', age: 62 }
        ].slice(0, patientCount);

        // Load patients
        for (const patient of samplePatients) {
          try {
            await cosmos.query(`g.addV('Patient').property('id', '${patient.id}').property('patientId', '${patient.patientId}').property('firstName', '${patient.firstName}').property('lastName', '${patient.lastName}').property('gender', '${patient.gender}').property('age', ${patient.age})`);
            stats.vertices++;
          } catch (e) {
            stats.errors.push(`Patient ${patient.id}: ${e.message}`);
          }
        }

        // Load diagnoses
        const sampleDiagnoses = [
          { id: 'D001', diagnosisId: 'D001', patientId: 'P001', icdCode: 'E11.9', description: 'Type 2 diabetes', status: 'active' },
          { id: 'D002', diagnosisId: 'D002', patientId: 'P001', icdCode: 'I10', description: 'Essential hypertension', status: 'active' },
          { id: 'D003', diagnosisId: 'D003', patientId: 'P002', icdCode: 'J45.20', description: 'Mild asthma', status: 'active' },
          { id: 'D004', diagnosisId: 'D004', patientId: 'P003', icdCode: 'I50.9', description: 'Heart failure', status: 'active' },
          { id: 'D005', diagnosisId: 'D005', patientId: 'P005', icdCode: 'I25.10', description: 'Coronary artery disease', status: 'active' }
        ].slice(0, patientCount);

        for (const dx of sampleDiagnoses) {
          try {
            await cosmos.query(`g.addV('Diagnosis').property('id', '${dx.id}').property('diagnosisId', '${dx.diagnosisId}').property('patientId', '${dx.patientId}').property('icdCode', '${dx.icdCode}').property('description', '${dx.description}').property('status', '${dx.status}')`);
            stats.vertices++;
            // Create edge
            await cosmos.query(`g.V().has('Patient', 'id', '${dx.patientId}').addE('HAS_DIAGNOSIS').to(g.V().has('Diagnosis', 'id', '${dx.id}'))`);
            stats.edges++;
          } catch (e) {
            stats.errors.push(`Diagnosis ${dx.id}: ${e.message}`);
          }
        }

        // Load medications
        const sampleMedications = [
          { id: 'M001', medicationId: 'M001', patientId: 'P001', name: 'Metformin 500mg', status: 'active' },
          { id: 'M002', medicationId: 'M002', patientId: 'P001', name: 'Lisinopril 10mg', status: 'active' },
          { id: 'M003', medicationId: 'M003', patientId: 'P002', name: 'Albuterol inhaler', status: 'active' },
          { id: 'M004', medicationId: 'M004', patientId: 'P003', name: 'Furosemide 40mg', status: 'active' },
          { id: 'M005', medicationId: 'M005', patientId: 'P005', name: 'Aspirin 81mg', status: 'active' }
        ].slice(0, patientCount);

        for (const med of sampleMedications) {
          try {
            await cosmos.query(`g.addV('Medication').property('id', '${med.id}').property('medicationId', '${med.medicationId}').property('patientId', '${med.patientId}').property('name', '${med.name}').property('status', '${med.status}')`);
            stats.vertices++;
            await cosmos.query(`g.V().has('Patient', 'id', '${med.patientId}').addE('PRESCRIBED').to(g.V().has('Medication', 'id', '${med.id}'))`);
            stats.edges++;
          } catch (e) {
            stats.errors.push(`Medication ${med.id}: ${e.message}`);
          }
        }

        // Load v2 entities if requested
        if (input.includeV2Entities) {
          // Care Gaps
          const sampleCareGaps = [
            { id: 'CG001', gapId: 'CG001', patientId: 'P001', measureCode: 'CDC-HbA1c', measureName: 'HbA1c Test', status: 'open', priority: 'high' },
            { id: 'CG002', gapId: 'CG002', patientId: 'P001', measureCode: 'CDC-EYE', measureName: 'Diabetic Eye Exam', status: 'open', priority: 'high' },
            { id: 'CG003', gapId: 'CG003', patientId: 'P003', measureCode: 'CBP', measureName: 'Blood Pressure Control', status: 'open', priority: 'high' }
          ];

          for (const gap of sampleCareGaps) {
            try {
              await cosmos.query(`g.addV('CareGap').property('id', '${gap.id}').property('gapId', '${gap.gapId}').property('patientId', '${gap.patientId}').property('measureCode', '${gap.measureCode}').property('measureName', '${gap.measureName}').property('status', '${gap.status}').property('priority', '${gap.priority}')`);
              stats.vertices++;
              await cosmos.query(`g.V().has('CareGap', 'id', '${gap.id}').addE('IDENTIFIED_GAP').to(g.V().has('Patient', 'id', '${gap.patientId}'))`);
              stats.edges++;
            } catch (e) {
              stats.errors.push(`CareGap ${gap.id}: ${e.message}`);
            }
          }

          // Treatment Plans
          const samplePlans = [
            { id: 'TP001', planId: 'TP001', patientId: 'P001', title: 'Diabetes Management Plan', status: 'active' }
          ];

          for (const plan of samplePlans) {
            try {
              await cosmos.query(`g.addV('TreatmentPlan').property('id', '${plan.id}').property('planId', '${plan.planId}').property('patientId', '${plan.patientId}').property('title', '${plan.title}').property('status', '${plan.status}')`);
              stats.vertices++;
              await cosmos.query(`g.V().has('Patient', 'id', '${plan.patientId}').addE('HAS_PLAN').to(g.V().has('TreatmentPlan', 'id', '${plan.id}'))`);
              stats.edges++;
            } catch (e) {
              stats.errors.push(`TreatmentPlan ${plan.id}: ${e.message}`);
            }
          }

          // Consents
          const sampleConsents = [
            { id: 'CON001', consentId: 'CON001', patientId: 'P001', consentType: 'TREATMENT', status: 'active' },
            { id: 'CON002', consentId: 'CON002', patientId: 'P002', consentType: 'TREATMENT', status: 'active' }
          ];

          for (const consent of sampleConsents) {
            try {
              await cosmos.query(`g.addV('Consent').property('id', '${consent.id}').property('consentId', '${consent.consentId}').property('patientId', '${consent.patientId}').property('consentType', '${consent.consentType}').property('status', '${consent.status}')`);
              stats.vertices++;
              await cosmos.query(`g.V().has('Patient', 'id', '${consent.patientId}').addE('CONSENTED_TO').to(g.V().has('Consent', 'id', '${consent.id}'))`);
              stats.edges++;
            } catch (e) {
              stats.errors.push(`Consent ${consent.id}: ${e.message}`);
            }
          }

          // Drug Interactions (reference data)
          const sampleInteractions = [
            { id: 'DI001', drug1Code: '161', drug1Name: 'Warfarin', drug2Code: '1191', drug2Name: 'Aspirin', severity: 'MAJOR' },
            { id: 'DI002', drug1Code: '6809', drug1Name: 'Simvastatin', drug2Code: '4829', drug2Name: 'Clarithromycin', severity: 'CONTRAINDICATED' }
          ];

          for (const interaction of sampleInteractions) {
            try {
              await cosmos.query(`g.addV('DrugInteraction').property('id', '${interaction.id}').property('drug1Code', '${interaction.drug1Code}').property('drug1Name', '${interaction.drug1Name}').property('drug2Code', '${interaction.drug2Code}').property('drug2Name', '${interaction.drug2Name}').property('severity', '${interaction.severity}')`);
              stats.vertices++;
            } catch (e) {
              stats.errors.push(`DrugInteraction ${interaction.id}: ${e.message}`);
            }
          }
        }

        return {
          success: true,
          message: `Loaded synthetic data (${input.dataSet} set)`,
          stats,
          dataSet: input.dataSet,
          includeV2: input.includeV2Entities
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'clear_graph_data',
    description: 'Clear all data from the healthcare graph. Use with caution! Optionally filter by vertex label.',
    input_schema: {
      type: 'object',
      properties: {
        database: {
          type: 'string',
          enum: ['primary', 'secondary'],
          description: 'Which Gremlin database to clear. primary=8901, secondary=8902',
          default: 'secondary'
        },
        scope: {
          type: 'string',
          enum: ['all', 'patients_only', 'clinical_only', 'reference_only'],
          description: 'What to clear: all data, only patient data, only clinical data, or only reference data',
          default: 'all'
        },
        confirmPhrase: {
          type: 'string',
          description: 'Type "CONFIRM DELETE" to proceed with deletion'
        }
      },
      required: ['confirmPhrase']
    },
    handler: async (orchestrator, input) => {
      if (input.confirmPhrase !== 'CONFIRM DELETE') {
        return { success: false, error: 'Safety check failed. Type "CONFIRM DELETE" to confirm.' };
      }

      try {
        const dbAlias = input.database || 'secondary';
        let cosmos = orchestrator.cosmosGremlinClient;

        if (dbAlias === 'secondary') {
          cosmos = CosmosGremlinClient.getClient('secondary');
          if (!cosmos.initialized) {
            await cosmos.initialize();
          }
        }

        if (!cosmos?.initialized) {
          return { success: false, error: `Cosmos Gremlin client (${dbAlias}) not initialized` };
        }

        let deleted = { vertices: 0, edges: 0 };

        switch (input.scope) {
          case 'all':
            const allStats = await cosmos.getStats();
            deleted.vertices = allStats.vertices || 0;
            deleted.edges = allStats.edges || 0;
            await cosmos.query('g.V().drop()');
            break;

          case 'patients_only':
            const patientLabels = ['Patient', 'Encounter', 'Diagnosis', 'Medication', 'LabResult', 'VitalSigns', 'Allergy', 'Appointment', 'ClinicalNote'];
            for (const label of patientLabels) {
              const count = await cosmos.query(`g.V().hasLabel('${label}').count()`);
              deleted.vertices += count[0] || 0;
              await cosmos.query(`g.V().hasLabel('${label}').drop()`);
            }
            break;

          case 'clinical_only':
            const clinicalLabels = ['CareGap', 'TreatmentPlan', 'CarePlanGoal', 'Consent', 'FamilyHistory', 'ImmunizationRecord', 'ReferralOrder'];
            for (const label of clinicalLabels) {
              const count = await cosmos.query(`g.V().hasLabel('${label}').count()`);
              deleted.vertices += count[0] || 0;
              await cosmos.query(`g.V().hasLabel('${label}').drop()`);
            }
            break;

          case 'reference_only':
            const refLabels = ['DrugInteraction', 'KnowledgeEntry', '_Schema'];
            for (const label of refLabels) {
              const count = await cosmos.query(`g.V().hasLabel('${label}').count()`);
              deleted.vertices += count[0] || 0;
              await cosmos.query(`g.V().hasLabel('${label}').drop()`);
            }
            break;
        }

        return {
          success: true,
          message: `Cleared ${input.scope} data`,
          deleted,
          scope: input.scope
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_v2_schema_stats',
    description: 'Get statistics for v2 schema entities (CareGap, TreatmentPlan, Consent, DrugInteraction, etc.)',
    input_schema: {
      type: 'object',
      properties: {
        database: {
          type: 'string',
          enum: ['primary', 'secondary'],
          description: 'Which Gremlin database to query. primary=8901, secondary=8902',
          default: 'primary'
        },
        includeDetails: {
          type: 'boolean',
          description: 'Include detailed breakdown',
          default: true
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const dbAlias = input.database || 'primary';
        let cosmos = orchestrator.cosmosGremlinClient;

        if (dbAlias === 'secondary') {
          cosmos = CosmosGremlinClient.getClient('secondary');
          if (!cosmos.initialized) {
            await cosmos.initialize();
          }
        }

        if (!cosmos?.initialized) {
          return { success: false, error: `Cosmos Gremlin client (${dbAlias}) not initialized` };
        }

        const v2Labels = [
          'CareGap', 'TreatmentPlan', 'CarePlanGoal', 'DrugInteraction',
          'Consent', 'FamilyHistory', 'ImmunizationRecord', 'ReferralOrder'
        ];

        const stats = {
          v2EntityCounts: {},
          totalV2Entities: 0,
          v2EdgeCounts: {},
          totalV2Edges: 0
        };

        for (const label of v2Labels) {
          const count = await cosmos.query(`g.V().hasLabel('${label}').count()`);
          stats.v2EntityCounts[label] = count[0] || 0;
          stats.totalV2Entities += count[0] || 0;
        }

        const v2Edges = [
          'IDENTIFIED_GAP', 'CLOSES_GAP', 'HAS_PLAN', 'HAS_GOAL', 'ACHIEVED_BY',
          'ADDRESSES', 'INTERACTS_WITH', 'CONSENTED_TO', 'HAS_FAMILY_HISTORY',
          'HAS_IMMUNIZATION', 'HAS_REFERRAL', 'REFERRED_FOR'
        ];

        for (const edge of v2Edges) {
          const count = await cosmos.query(`g.E().hasLabel('${edge}').count()`);
          stats.v2EdgeCounts[edge] = count[0] || 0;
          stats.totalV2Edges += count[0] || 0;
        }

        // Get care gap status breakdown
        if (input.includeDetails && stats.v2EntityCounts['CareGap'] > 0) {
          const gapStatus = await cosmos.query(`g.V().hasLabel('CareGap').groupCount().by('status')`);
          stats.careGapsByStatus = gapStatus[0] || {};

          const gapPriority = await cosmos.query(`g.V().hasLabel('CareGap').groupCount().by('priority')`);
          stats.careGapsByPriority = gapPriority[0] || {};
        }

        // Get treatment plan status breakdown
        if (input.includeDetails && stats.v2EntityCounts['TreatmentPlan'] > 0) {
          const planStatus = await cosmos.query(`g.V().hasLabel('TreatmentPlan').groupCount().by('status')`);
          stats.treatmentPlansByStatus = planStatus[0] || {};
        }

        // Get consent type breakdown
        if (input.includeDetails && stats.v2EntityCounts['Consent'] > 0) {
          const consentTypes = await cosmos.query(`g.V().hasLabel('Consent').groupCount().by('consentType')`);
          stats.consentsByType = consentTypes[0] || {};
        }

        // Get drug interaction severity breakdown
        if (input.includeDetails && stats.v2EntityCounts['DrugInteraction'] > 0) {
          const severities = await cosmos.query(`g.V().hasLabel('DrugInteraction').groupCount().by('severity')`);
          stats.interactionsBySeverity = severities[0] || {};
        }

        return {
          success: true,
          schemaVersion: '2.0',
          ...stats
        };

      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  }
];

// Add data management tools to exports
export const allCosmosSchemaTools = [...cosmosSchemaTools, ...dataManagementTools];

export default cosmosSchemaTools;
