/**
 * BPDL Design Tools for Claude Service Builder Agent
 *
 * Tools for designing Business Process Definition Language (BPDL) processes
 */

export const bpdlDesignTools = [
  {
    name: 'design_business_process',
    description: 'Convert natural language business process description into structured BPDL (Business Process Definition Language) YAML. Analyzes requirements and generates executable process definitions.',
    input_schema: {
      type: 'object',
      properties: {
        description: {
          type: 'string',
          description: 'Natural language description of the business process (e.g., "Employee onboarding with background checks and equipment provisioning")'
        },
        context: {
          type: 'object',
          description: 'Additional context about the process',
          properties: {
            industry: { type: 'string', description: 'Industry context (e.g., Technology, Healthcare)' },
            companySize: { type: 'string', description: 'Company size (e.g., 100-500 employees)' },
            existingSystems: { type: 'string', description: 'Existing systems to integrate with' }
          }
        }
      },
      required: ['description']
    },
    handler: async (orchestrator, input) => {
      const { description, context = {} } = input;

      try {
        // Build analysis prompt
        const analysisPrompt = `
Analyze this business process description and create a structured breakdown:

CUSTOMER DESCRIPTION:
"${description}"

CONTEXT:
- Industry: ${context.industry || 'General'}
- Company Size: ${context.companySize || 'Unknown'}
- Existing Systems: ${context.existingSystems || 'None specified'}

Create a business process analysis with:
1. Process Name (clear, descriptive)
2. Key Steps (in logical order)
3. Required Inputs (data types and validation rules)
4. Expected Outputs (what the process produces)
5. Integration Points (external systems needed)
6. Validation Rules (data quality requirements)
7. Error Handling Needs (failure scenarios)

Respond in JSON format with this structure:
{
  "processName": "string",
  "steps": [{"name": "string", "type": "string", "description": "string"}],
  "inputs": [{"name": "string", "type": "string", "required": boolean}],
  "outputs": [{"name": "string", "type": "string"}],
  "integrations": [{"system": "string", "purpose": "string"}],
  "validationRules": [{"field": "string", "rule": "string"}],
  "errorHandling": [{"scenario": "string", "action": "string"}]
}`;

        // Call LLM for analysis
        const analysisResult = await orchestrator.processRequest({
          action: 'llm/invoke',
          orgId: 'platform',
          userId: input._actor || 'developer',
          body: {
            systemPrompt: 'You are a business process analyst. Create structured process definitions from natural language descriptions. Return ONLY valid JSON.',
            userPrompt: analysisPrompt,
            temperature: 0.3,
            maxTokens: 2000
          }
        });

        const processAnalysis = JSON.parse(extractJSON(analysisResult.response));

        // Generate BPDL YAML
        const bpdlPrompt = `
Convert this business process analysis into Business Process Definition Language (BPDL):

PROCESS ANALYSIS:
${JSON.stringify(processAnalysis, null, 2)}

Generate a complete BPDL YAML definition following this structure:

business_process:
  name: "Process Name"
  version: "1.0"
  description: "Brief description"

  inputs:
    - field_name: {type: string/number/object, required: true/false, description: ""}

  steps:
    - step_name:
        type: validation/api_call/ai_analysis/database_operation/decision/notification
        description: "What this step does"
        config:
          # Step-specific configuration
        input: \${variable_name}
        output: result_variable_name
        error_handling:
          on_failure: retry/skip/abort
          max_retries: 3

  outputs:
    - output_name: {type: string, description: ""}

  error_handling:
    default_action: abort/continue
    notification_channel: email/slack

Return valid YAML only.`;

        const bpdlResult = await orchestrator.processRequest({
          action: 'llm/invoke',
          orgId: 'platform',
          userId: input._actor || 'developer',
          body: {
            systemPrompt: 'Generate executable BPDL definitions. Use proper YAML syntax. Return ONLY the YAML.',
            userPrompt: bpdlPrompt,
            temperature: 0.2,
            maxTokens: 3000
          }
        });

        const bpdlYaml = extractYAML(bpdlResult.response);

        return {
          success: true,
          processName: processAnalysis.processName,
          analysis: processAnalysis,
          bpdl: bpdlYaml,
          recommendations: {
            performance: [
              'Consider parallel execution for independent steps',
              'Cache frequently accessed data',
              'Use async operations for external API calls'
            ],
            security: [
              'Validate all inputs before processing',
              'Encrypt sensitive data at rest and in transit',
              'Implement rate limiting for external calls'
            ],
            scalability: [
              'Design for horizontal scaling',
              'Implement queue-based processing for high volume',
              'Use database connection pooling'
            ]
          }
        };

      } catch (error) {
        throw new Error(`Failed to design business process: ${error.message}`);
      }
    }
  },

  {
    name: 'refine_process',
    description: 'Refine an existing BPDL process definition based on feedback or new requirements. Updates the process while maintaining integrity.',
    input_schema: {
      type: 'object',
      properties: {
        bpdl: {
          type: 'string',
          description: 'Current BPDL YAML definition'
        },
        feedback: {
          type: 'string',
          description: 'Feedback or changes requested (e.g., "Add email notification step after approval")'
        }
      },
      required: ['bpdl', 'feedback']
    },
    handler: async (orchestrator, input) => {
      const { bpdl, feedback } = input;

      try {
        const refinementPrompt = `
Refine this business process based on feedback:

CURRENT BPDL:
\`\`\`yaml
${bpdl}
\`\`\`

FEEDBACK:
"${feedback}"

Modify the BPDL to address the feedback while maintaining:
1. Process integrity (logical flow)
2. Data validation (input/output consistency)
3. Error handling (failure scenarios)
4. Integration compatibility (external systems)

Return JSON with:
{
  "changes": [{"step": "string", "before": "string", "after": "string", "reason": "string"}],
  "updatedBPDL": "YAML string"
}`;

        const refinedResult = await orchestrator.processRequest({
          action: 'llm/invoke',
          orgId: 'platform',
          userId: input._actor || 'developer',
          body: {
            systemPrompt: 'Refine business process definitions based on feedback. Maintain backward compatibility where possible. Return valid JSON.',
            userPrompt: refinementPrompt,
            temperature: 0.3,
            maxTokens: 3000
          }
        });

        const refinement = JSON.parse(extractJSON(refinedResult.response));

        return {
          success: true,
          originalBPDL: bpdl,
          updatedBPDL: refinement.updatedBPDL,
          changes: refinement.changes,
          impactAssessment: {
            breakingChanges: refinement.changes.filter(c => c.reason.includes('breaking')).length,
            addedSteps: refinement.changes.filter(c => c.before === 'none').length,
            modifiedSteps: refinement.changes.filter(c => c.before !== 'none' && c.after !== 'removed').length,
            removedSteps: refinement.changes.filter(c => c.after === 'removed').length
          }
        };

      } catch (error) {
        throw new Error(`Failed to refine process: ${error.message}`);
      }
    }
  }
];

/**
 * Extract JSON from LLM response
 */
function extractJSON(text) {
  const jsonMatch = text.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    throw new Error('No JSON found in response');
  }
  return jsonMatch[0];
}

/**
 * Extract YAML from LLM response
 */
function extractYAML(text) {
  const yamlMatch = text.match(/```ya?ml\n([\s\S]*?)\n```/);
  if (yamlMatch) {
    return yamlMatch[1];
  }
  return text.trim();
}
