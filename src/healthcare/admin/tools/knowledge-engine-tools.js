/**
 * Knowledge Engine Tools for Healthcare Admin Agent
 *
 * Manage clinical knowledge bases, drug interactions, and guidelines
 * Now queries from Gremlin graph database with loaded knowledge packs
 *
 * NOTE: Uses TinkerPop Gremlin Server which requires .properties() to retrieve
 * vertex properties (valueMap/elementMap return empty objects on this server)
 */

import { CosmosGremlinClient } from '../../../database/CosmosGremlinClient.js';

/**
 * Helper to convert properties array to object
 * TinkerPop returns: [{key: 'name', value: 'X'}, {key: 'type', value: 'Y'}]
 */
function propsToObject(propsArray) {
  const obj = {};
  if (!Array.isArray(propsArray)) return obj;
  for (const prop of propsArray) {
    if (prop.key && prop.value !== undefined) {
      obj[prop.key] = prop.value;
    }
  }
  return obj;
}

/**
 * Helper to get vertices with their properties
 */
async function getVerticesWithProps(client, label, limit = 50) {
  // First get vertices
  const vertices = await client.query(`g.V().hasLabel('${label}').limit(${limit})`);
  const results = [];

  // For each vertex, get its properties
  for (const vertex of vertices) {
    const props = await client.query(`g.V(${vertex.id}).properties()`);
    const propsObj = propsToObject(props);
    propsObj._vertexId = vertex.id;
    propsObj._label = vertex.label;
    results.push(propsObj);
  }

  return results;
}

export const knowledgeEngineTools = [
  {
    name: 'query_clinical_knowledge',
    description: 'Search clinical guidelines, protocols, and knowledge bases from the healthcare graph.',
    input_schema: {
      type: 'object',
      properties: {
        query: {
          type: 'string',
          description: 'Search query for clinical knowledge (matches against name, description, category)'
        },
        category: {
          type: 'string',
          enum: ['guidelines', 'protocols', 'drug_interactions', 'reference_ranges', 'care_gaps', 'all'],
          description: 'Knowledge category to search',
          default: 'all'
        },
        conditionCode: {
          type: 'string',
          description: 'ICD-10 condition code filter (e.g., E11 for diabetes, I10 for hypertension)'
        },
        database: {
          type: 'string',
          description: 'Database alias to query (primary or secondary)',
          default: 'secondary'
        },
        limit: {
          type: 'number',
          default: 20
        }
      },
      required: ['query']
    },
    handler: async (orchestrator, input) => {
      try {
        const alias = input.database || 'secondary';
        const client = CosmosGremlinClient.getClient(alias);

        if (!client.initialized) {
          await client.initialize();
        }

        // Map category to vertex labels
        const categoryLabels = {
          guidelines: ['ClinicalGuideline'],
          protocols: ['Protocol'],
          drug_interactions: ['DrugInteraction'],
          reference_ranges: ['ReferenceRange'],
          care_gaps: ['CareGapDefinition'],
          all: ['ClinicalGuideline', 'Protocol', 'DrugInteraction', 'ReferenceRange', 'CareGapDefinition', 'KnowledgeEntry']
        };

        const labels = categoryLabels[input.category || 'all'];
        const queryLower = input.query.toLowerCase();
        const results = [];

        // Query each label type
        for (const label of labels) {
          try {
            const vertices = await getVerticesWithProps(client, label, input.limit || 20);

            // Filter by text search on properties
            for (const vertex of vertices) {
              const name = (vertex.name || '').toLowerCase();
              const description = (vertex.description || '').toLowerCase();
              const category = (vertex.category || '').toLowerCase();

              if (name.includes(queryLower) ||
                  description.includes(queryLower) ||
                  category.includes(queryLower)) {
                results.push({
                  id: vertex.id || vertex._vertexId,
                  label: vertex._label || label,
                  name: vertex.name,
                  category: vertex.category,
                  description: typeof vertex.description === 'string' ? vertex.description.substring(0, 200) : '',
                  conditionCode: vertex.conditionCode,
                  source: vertex.source
                });
              }
            }
          } catch (labelError) {
            // Continue with other labels
          }
        }

        return {
          success: true,
          query: input.query,
          category: input.category,
          database: alias,
          resultCount: results.length,
          results: results.slice(0, input.limit || 20)
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_treatment_guideline',
    description: 'Get detailed treatment guideline for a specific condition from the knowledge graph.',
    input_schema: {
      type: 'object',
      properties: {
        condition: {
          type: 'string',
          description: 'Condition name or ICD-10 code (e.g., "diabetes", "E11", "hypertension", "I10")'
        },
        includeProtocols: {
          type: 'boolean',
          description: 'Include step-by-step treatment protocols',
          default: true
        },
        database: {
          type: 'string',
          default: 'secondary'
        }
      },
      required: ['condition']
    },
    handler: async (orchestrator, input) => {
      try {
        const alias = input.database || 'secondary';
        const client = CosmosGremlinClient.getClient(alias);

        if (!client.initialized) {
          await client.initialize();
        }

        const condition = input.condition.toLowerCase();

        // Find guidelines matching the condition
        const guidelines = await getVerticesWithProps(client, 'ClinicalGuideline', 50);

        // Filter by condition
        const matchingGuidelines = guidelines.filter(g => {
          const name = (g.name || '').toLowerCase();
          const code = (g.conditionCode || '').toLowerCase();
          const condName = (g.conditionName || '').toLowerCase();
          const category = (g.category || '').toLowerCase();

          return name.includes(condition) ||
                 code.includes(condition) ||
                 condName.includes(condition) ||
                 category.includes(condition);
        });

        const results = [];

        for (const guideline of matchingGuidelines) {
          const guidelineData = {
            id: guideline.id,
            name: guideline.name,
            category: guideline.category,
            conditionCode: guideline.conditionCode,
            conditionName: guideline.conditionName,
            source: guideline.source,
            protocols: []
          };

          // Get associated protocols if requested
          if (input.includeProtocols && guideline.id) {
            try {
              // Find protocols connected to this guideline
              const protocolVertices = await client.query(
                `g.V().has('id', '${guideline.id}').out().hasLabel('Protocol').limit(20)`
              );

              for (const pv of protocolVertices) {
                const pProps = await client.query(`g.V(${pv.id}).properties()`);
                const protocol = propsToObject(pProps);
                guidelineData.protocols.push({
                  id: protocol.id,
                  name: protocol.name,
                  type: protocol.type,
                  step: protocol.step,
                  drug: protocol.drug,
                  indication: protocol.indication,
                  frequency: protocol.frequency,
                  target: protocol.target
                });
              }
            } catch (protocolError) {
              // Continue without protocols
            }
          }

          results.push(guidelineData);
        }

        return {
          success: true,
          condition: input.condition,
          database: alias,
          guidelineCount: results.length,
          guidelines: results
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_reference_range',
    description: 'Get reference ranges for lab tests and vital signs.',
    input_schema: {
      type: 'object',
      properties: {
        testName: {
          type: 'string',
          description: 'Lab test or vital sign name (e.g., "hba1c", "blood_pressure", "egfr")'
        },
        database: {
          type: 'string',
          default: 'secondary'
        }
      },
      required: ['testName']
    },
    handler: async (orchestrator, input) => {
      try {
        const alias = input.database || 'secondary';
        const client = CosmosGremlinClient.getClient(alias);

        if (!client.initialized) {
          await client.initialize();
        }

        const testLower = input.testName.toLowerCase().replace(/[^a-z0-9]/g, '');

        const ranges = await getVerticesWithProps(client, 'ReferenceRange', 50);

        const matching = ranges.filter(r => {
          const name = (r.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          const testName = (r.testName || '').toLowerCase().replace(/[^a-z0-9]/g, '');
          return name.includes(testLower) || testName.includes(testLower);
        });

        const results = matching.map(r => ({
          id: r.id,
          name: r.name,
          testName: r.testName,
          normal: r.normal,
          high: r.high,
          low: r.low,
          optimal: r.optimal,
          prediabetes: r.prediabetes,
          diabetes: r.diabetes,
          stage1: r.stage1,
          stage2: r.stage2
        }));

        return {
          success: true,
          testName: input.testName,
          database: alias,
          rangeCount: results.length,
          ranges: results
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_care_gap_rules',
    description: 'Get care gap detection rules and requirements.',
    input_schema: {
      type: 'object',
      properties: {
        condition: {
          type: 'string',
          description: 'Condition to get care gap rules for (e.g., "diabetes", "hypertension")'
        },
        database: {
          type: 'string',
          default: 'secondary'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const alias = input.database || 'secondary';
        const client = CosmosGremlinClient.getClient(alias);

        if (!client.initialized) {
          await client.initialize();
        }

        const gaps = await getVerticesWithProps(client, 'CareGapDefinition', 50);

        let results = gaps;

        if (input.condition) {
          const condLower = input.condition.toLowerCase();
          results = gaps.filter(g => {
            const name = (g.name || '').toLowerCase();
            const code = (g.gapCode || '').toLowerCase();
            const condition = (g.condition || '').toLowerCase();
            return name.includes(condLower) || code.includes(condLower) || condition.includes(condLower);
          });
        }

        const gapRules = results.map(g => ({
          id: g.id,
          name: g.name,
          gapCode: g.gapCode,
          condition: g.condition,
          requirement: g.requirement,
          lookback: g.lookback,
          cptCodes: g.cptCodes,
          loincCodes: g.loincCodes
        }));

        return {
          success: true,
          condition: input.condition,
          database: alias,
          ruleCount: gapRules.length,
          rules: gapRules
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'check_drug_interactions',
    description: 'Check for drug interactions between medications using the knowledge graph.',
    input_schema: {
      type: 'object',
      properties: {
        drugs: {
          type: 'array',
          items: { type: 'string' },
          description: 'List of drug names to check for interactions'
        },
        severity: {
          type: 'string',
          enum: ['all', 'major', 'moderate'],
          description: 'Minimum severity to return',
          default: 'all'
        },
        database: {
          type: 'string',
          default: 'secondary'
        }
      },
      required: ['drugs']
    },
    handler: async (orchestrator, input) => {
      try {
        const alias = input.database || 'secondary';
        const client = CosmosGremlinClient.getClient(alias);

        if (!client.initialized) {
          await client.initialize();
        }

        // Get all drug interactions from the knowledge graph
        const graphInteractions = await getVerticesWithProps(client, 'DrugInteraction', 100);

        const interactions = [];
        const drugs = input.drugs.map(d => d.toLowerCase());

        // Check input drugs against graph interactions
        for (const interaction of graphInteractions) {
          const drug1 = (interaction.drug1 || '').toLowerCase();
          const drug2 = (interaction.drug2 || '').toLowerCase();
          const severity = interaction.severity;

          // Check if any input drug pair matches this interaction
          let matched = false;
          let matchedDrug1 = null;
          let matchedDrug2 = null;

          for (let i = 0; i < drugs.length; i++) {
            for (let j = i + 1; j < drugs.length; j++) {
              if ((drugs[i].includes(drug1) || drug1.includes(drugs[i])) &&
                  (drugs[j].includes(drug2) || drug2.includes(drugs[j]))) {
                matched = true;
                matchedDrug1 = input.drugs[i];
                matchedDrug2 = input.drugs[j];
              } else if ((drugs[i].includes(drug2) || drug2.includes(drugs[i])) &&
                         (drugs[j].includes(drug1) || drug1.includes(drugs[j]))) {
                matched = true;
                matchedDrug1 = input.drugs[i];
                matchedDrug2 = input.drugs[j];
              }
            }
          }

          if (matched) {
            if (input.severity === 'all' ||
                input.severity === severity ||
                (input.severity === 'moderate' && severity === 'major')) {
              interactions.push({
                drug1: matchedDrug1,
                drug2: matchedDrug2,
                severity: severity,
                effect: interaction.effect,
                description: interaction.description,
                recommendation: interaction.recommendation,
                source: interaction.source || 'knowledge-graph'
              });
            }
          }
        }

        // Deduplicate interactions
        const seen = new Set();
        const uniqueInteractions = interactions.filter(i => {
          const key = `${i.drug1}-${i.drug2}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        });

        return {
          success: true,
          drugsChecked: input.drugs,
          database: alias,
          interactionCount: uniqueInteractions.length,
          interactions: uniqueInteractions,
          hasMajorInteractions: uniqueInteractions.some(i => i.severity === 'major'),
          recommendation: uniqueInteractions.length > 0
            ? 'Review interactions with clinical pharmacist'
            : 'No significant interactions found in knowledge base'
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'get_knowledge_sources',
    description: 'List all knowledge packs loaded in the graph database with their statistics.',
    input_schema: {
      type: 'object',
      properties: {
        includeStats: {
          type: 'boolean',
          description: 'Include entry counts by type',
          default: true
        },
        database: {
          type: 'string',
          default: 'secondary'
        }
      }
    },
    handler: async (orchestrator, input) => {
      try {
        const alias = input.database || 'secondary';
        const client = CosmosGremlinClient.getClient(alias);

        if (!client.initialized) {
          await client.initialize();
        }

        // Get knowledge entry packs
        const packs = await getVerticesWithProps(client, 'KnowledgeEntry', 20);
        const knowledgePacks = packs.filter(p => p.type === 'knowledge-pack');

        const sources = [];

        for (const pack of knowledgePacks) {
          let entryCount = 0;
          if (input.includeStats && pack.id) {
            // Count related entries
            try {
              const related = await client.query(
                `g.V().has('id', '${pack.id}').out().count()`
              );
              entryCount = related[0] || 0;
            } catch (e) {
              // Ignore count errors
            }
          }

          sources.push({
            id: pack.id,
            name: pack.name,
            version: pack.version,
            description: pack.description,
            source: pack.source,
            lastUpdated: pack.lastUpdated,
            entryCount: entryCount,
            type: 'knowledge-pack'
          });
        }

        // Get stats by vertex type
        const stats = await client.getStats();

        const typeStats = {
          ClinicalGuideline: stats.vertexLabels?.ClinicalGuideline || 0,
          Protocol: stats.vertexLabels?.Protocol || 0,
          DrugInteraction: stats.vertexLabels?.DrugInteraction || 0,
          ReferenceRange: stats.vertexLabels?.ReferenceRange || 0,
          CareGapDefinition: stats.vertexLabels?.CareGapDefinition || 0,
          KnowledgeEntry: stats.vertexLabels?.KnowledgeEntry || 0
        };

        return {
          success: true,
          database: alias,
          packCount: sources.length,
          sources: sources,
          typeStatistics: input.includeStats ? typeStats : undefined,
          totalKnowledgeVertices: Object.values(typeStats).reduce((a, b) => a + b, 0),
          graphStats: {
            totalVertices: stats.vertices,
            totalEdges: stats.edges
          }
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  },

  {
    name: 'update_knowledge_entry',
    description: 'Update a clinical knowledge entry. Requires confirmation and justification.',
    input_schema: {
      type: 'object',
      properties: {
        entryId: {
          type: 'string',
          description: 'Knowledge entry ID to update'
        },
        title: {
          type: 'string',
          description: 'New title (optional)'
        },
        content: {
          type: 'string',
          description: 'New content'
        },
        source: {
          type: 'string',
          description: 'Source of the update'
        },
        justification: {
          type: 'string',
          description: 'Reason for the update'
        },
        reviewedBy: {
          type: 'string',
          description: 'Clinical reviewer who approved the change'
        },
        confirm: {
          type: 'boolean',
          default: false
        }
      },
      required: ['entryId', 'content', 'justification', 'reviewedBy', 'confirm']
    },
    handler: async (orchestrator, input) => {
      if (!input.confirm) {
        return {
          success: false,
          error: 'Confirmation required',
          message: `Updating clinical knowledge requires confirmation. Provide reviewedBy and set confirm: true.`,
          requirements: {
            entryId: input.entryId,
            hasJustification: !!input.justification,
            hasReviewer: !!input.reviewedBy
          }
        };
      }

      try {
        const db = orchestrator.arango?.db;

        const update = {
          entryId: input.entryId,
          title: input.title,
          content: input.content,
          source: input.source,
          justification: input.justification,
          reviewedBy: input.reviewedBy,
          updatedAt: new Date().toISOString(),
          updatedBy: input._actor || 'system',
          version: Date.now()
        };

        // Store update (in production, this would update the actual knowledge base)
        if (db) {
          const col = db.collection('healthcare_knowledge_updates');
          const exists = await col.exists();
          if (!exists) {
            await db.createCollection('healthcare_knowledge_updates');
          }
          await col.save(update);
        }

        // Audit log
        if (orchestrator.adminAgent?.auditLogger) {
          await orchestrator.adminAgent.auditLogger.log({
            action: 'update_knowledge_entry',
            actor: input._actor || 'system',
            resourceType: 'KnowledgeEntry',
            resourceId: input.entryId,
            operation: 'UPDATE',
            changes: update,
            category: 'KNOWLEDGE_MANAGEMENT',
            metadata: {
              reviewedBy: input.reviewedBy,
              justification: input.justification
            }
          });
        }

        return {
          success: true,
          entryId: input.entryId,
          version: update.version,
          message: `Knowledge entry ${input.entryId} updated successfully`,
          audit: {
            reviewedBy: input.reviewedBy,
            justification: input.justification
          }
        };
      } catch (error) {
        return { success: false, error: error.message };
      }
    }
  }
];
