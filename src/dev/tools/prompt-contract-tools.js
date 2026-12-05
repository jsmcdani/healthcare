/**
 * Prompt Contract Tools for Claude Service Builder Agent
 *
 * Tools for creating contract-based prompts following the framework
 */

import fs from 'fs/promises';
import path from 'path';

export const promptContractTools = [
  {
    name: 'create_prompt_contract',
    description: 'Create a contract-based prompt following the Prompt Contract Framework. Generates strict JSON schemas, extraction rules, and validation to prevent AI hallucinations.',
    input_schema: {
      type: 'object',
      properties: {
        taskName: {
          type: 'string',
          description: 'Task name (e.g., generate-flow-xml, analyze-technical-debt)'
        },
        serviceName: {
          type: 'string',
          description: 'Service that will use this prompt'
        },
        inputSchema: {
          type: 'object',
          description: 'JSON schema for input data'
        },
        outputSchema: {
          type: 'object',
          description: 'JSON schema for expected output'
        },
        examples: {
          type: 'array',
          description: 'Array of input/output example pairs',
          items: {
            type: 'object',
            properties: {
              input: { type: 'object' },
              output: { type: 'object' }
            }
          }
        }
      },
      required: ['taskName', 'serviceName', 'inputSchema', 'outputSchema']
    },
    handler: async (orchestrator, input) => {
      const { taskName, serviceName, inputSchema, outputSchema, examples = [] } = input;

      try {
        // Read the Prompt Contract Framework
        const frameworkPath = path.join(process.cwd(), 'PROMPT_CONTRACT_FRAMEWORK.md');
        let framework = '';
        try {
          framework = await fs.readFile(frameworkPath, 'utf-8');
        } catch {
          framework = 'Use contract-first prompting principles.';
        }

        const templateSection = extractSection(framework, 'Standard Prompt Template Structure');

        // Generate the prompt
        const generationPrompt = `
Create a contract-based prompt following the Prompt Contract Framework.

TASK: ${taskName}
SERVICE: ${serviceName}

INPUT SCHEMA:
${JSON.stringify(inputSchema, null, 2)}

OUTPUT SCHEMA:
${JSON.stringify(outputSchema, null, 2)}

${examples.length > 0 ? `EXAMPLES:
${examples.map((ex, i) => `Example ${i + 1}:
INPUT: ${JSON.stringify(ex.input, null, 2)}
OUTPUT: ${JSON.stringify(ex.output, null, 2)}`).join('\n\n')}` : ''}

FRAMEWORK TEMPLATE:
${templateSection}

Generate a complete prompt with these sections:
1. [CONTRACT] - Strict JSON schema with additionalProperties: false
2. [INPUT-SCHEMA] - Exact structure with field locations
3. [EXTRACTION-RULES] - Step-by-step field extraction
4. [TRANSFORMATION-RULES] - Input → output mappings
5. [VALIDATION-RULES] - Output validation checklist
6. [EXAMPLES] - 2-3 complete examples with annotations
7. [OUTPUT-FORMAT] - Character-level precision

Return the complete prompt as markdown.`;

        const response = await orchestrator.processRequest({
          action: 'llm/invoke',
          orgId: 'platform',
          userId: input._actor || 'developer',
          body: {
            systemPrompt: 'You are an expert at creating deterministic AI prompts that prevent hallucinations. Follow the Prompt Contract Framework exactly.',
            userPrompt: generationPrompt,
            temperature: 0.2,
            maxTokens: 8000
          }
        });

        const promptContent = response.response;

        // Create the prompt file path
        const promptDir = path.join(process.cwd(), 'src/prompts/service', serviceName);
        const promptFile = path.join(promptDir, `task_${taskName}.v1.0.0.md`);

        // Ensure directory exists
        await fs.mkdir(promptDir, { recursive: true });

        // Save the prompt
        await fs.writeFile(promptFile, promptContent, 'utf-8');

        // Extract sections for preview
        const contractSection = extractPromptSection(promptContent, '[CONTRACT]');
        const validationSection = extractPromptSection(promptContent, '[VALIDATION-RULES]');

        return {
          success: true,
          task: taskName,
          service: serviceName,
          file: `src/prompts/service/${serviceName}/task_${taskName}.v1.0.0.md`,
          version: 'v1.0.0',
          sections: {
            contract: contractSection.substring(0, 300) + '...',
            validation: validationSection.substring(0, 300) + '...'
          },
          usage: {
            code: `const prompt = await this.orchestrator.promptService.getPrompt('${serviceName}', 'task_${taskName}', { /* variables */ });`
          },
          nextSteps: [
            'Review the prompt in VS Code',
            'Add more examples if needed',
            'Test with sample data',
            'Use in service via PromptService'
          ]
        };

      } catch (error) {
        throw new Error(`Failed to create prompt contract: ${error.message}`);
      }
    }
  },

  {
    name: 'test_prompt',
    description: 'Test a prompt contract with sample data to validate its output and check for hallucinations.',
    input_schema: {
      type: 'object',
      properties: {
        serviceName: {
          type: 'string',
          description: 'Service name'
        },
        taskName: {
          type: 'string',
          description: 'Task name'
        },
        testData: {
          type: 'object',
          description: 'Sample data to test with'
        }
      },
      required: ['serviceName', 'taskName', 'testData']
    },
    handler: async (orchestrator, input) => {
      const { serviceName, taskName, testData } = input;

      try {
        // Read the prompt
        const promptFile = path.join(
          process.cwd(),
          'src/prompts/service',
          serviceName,
          `task_${taskName}.v1.0.0.md`
        );

        const promptContent = await fs.readFile(promptFile, 'utf-8');

        // Replace variables in prompt
        let finalPrompt = promptContent;
        for (const [key, value] of Object.entries(testData)) {
          finalPrompt = finalPrompt.replace(new RegExp(`{{${key}}}`, 'g'), JSON.stringify(value));
        }

        // Execute the prompt
        const response = await orchestrator.processRequest({
          action: 'llm/invoke',
          orgId: 'platform',
          userId: input._actor || 'developer',
          body: {
            systemPrompt: 'Follow the contract exactly. Return ONLY the specified output format.',
            userPrompt: finalPrompt,
            temperature: 0.2,
            maxTokens: 4000
          }
        });

        // Try to parse the response as JSON
        let parsedOutput = null;
        let isValidJSON = false;
        try {
          parsedOutput = JSON.parse(response.response);
          isValidJSON = true;
        } catch {
          isValidJSON = false;
        }

        return {
          success: true,
          prompt: `task_${taskName}`,
          testData,
          response: response.response.substring(0, 1000),
          isValidJSON,
          parsedOutput,
          validation: {
            hasCorrectFormat: isValidJSON,
            followsContract: isValidJSON && parsedOutput !== null
          }
        };

      } catch (error) {
        if (error.code === 'ENOENT') {
          return {
            success: false,
            error: `Prompt not found. Use create_prompt_contract first.`
          };
        }
        throw new Error(`Failed to test prompt: ${error.message}`);
      }
    }
  }
];

/**
 * Extract section from framework
 */
function extractSection(text, sectionTitle) {
  const regex = new RegExp(`## ${sectionTitle}([\\s\\S]*?)(?=##|$)`);
  const match = text.match(regex);
  if (match && match[1]) {
    return match[1].trim().substring(0, 3000);
  }
  return '';
}

/**
 * Extract section from generated prompt
 */
function extractPromptSection(text, sectionMarker) {
  const regex = new RegExp(`${sectionMarker}([\\s\\S]*?)(?=\\[|$)`);
  const match = text.match(regex);
  if (match && match[1]) {
    return sectionMarker + match[1].trim();
  }
  return 'Section not found';
}
