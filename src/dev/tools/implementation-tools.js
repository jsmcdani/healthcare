/**
 * Implementation Tools for Claude Service Builder Agent
 *
 * Tools for implementing service business logic
 */

import fs from 'fs/promises';
import path from 'path';

export const implementationTools = [
  {
    name: 'implement_service_logic',
    description: 'Implement business logic for a service using AI and proven patterns. Writes the process() method and helper methods following best practices.',
    input_schema: {
      type: 'object',
      properties: {
        serviceName: {
          type: 'string',
          description: 'Name of the service to implement (must already exist)'
        },
        requirements: {
          type: 'string',
          description: 'Detailed requirements for what the service should do'
        },
        useHavenLayer: {
          type: 'boolean',
          description: 'Whether to use Haven Layer for zero-latency queries',
          default: false
        },
        useLLM: {
          type: 'boolean',
          description: 'Whether this service needs LLM integration',
          default: false
        }
      },
      required: ['serviceName', 'requirements']
    },
    handler: async (orchestrator, input) => {
      const { serviceName, requirements, useHavenLayer = false, useLLM = false } = input;

      try {
        // Check if service exists
        const servicePath = path.join(process.cwd(), 'src/services', `${serviceName}.js`);
        let existingCode = '';
        try {
          existingCode = await fs.readFile(servicePath, 'utf-8');
        } catch {
          throw new Error(`Service not found: ${serviceName}. Use generate_service first.`);
        }

        // Read implementation guide
        const guidePath = path.join(process.cwd(), 'AI_BP_SERVICE_IMPLEMENTATION_GUIDE.md');
        let guideContent = '';
        try {
          guideContent = await fs.readFile(guidePath, 'utf-8');
        } catch {
          // Guide not found, use basic patterns
          guideContent = 'Use standard patterns for service implementation.';
        }

        // Extract relevant patterns
        const guideSection = useHavenLayer
          ? extractSection(guideContent, 'Haven Layer')
          : useLLM
            ? extractSection(guideContent, 'AI Intelligence Service')
            : extractSection(guideContent, 'Business Service');

        // Build implementation prompt
        const implementationPrompt = `
Implement business logic for a Servient platform service.

SERVICE NAME: ${serviceName}

REQUIREMENTS:
${requirements}

CONFIGURATION:
- Use Haven Layer: ${useHavenLayer ? 'Yes - use this.orchestrator.metadataGraph for queries' : 'No'}
- Use LLM Integration: ${useLLM ? 'Yes - use this.orchestrator.processRequest({ action: "llm/invoke", ... })' : 'No'}

IMPLEMENTATION PATTERNS:
${guideSection}

EXISTING CODE:
\`\`\`javascript
${existingCode}
\`\`\`

TASK:
Implement the process(orgId, params) method and any necessary helper methods.

REQUIREMENTS:
1. Process method signature: async process(orgId, params = {})
2. Return { success: true/false, ... }
3. Use defensive programming: data?.field || default
4. Add error handling with try/catch
5. Log with this.logger
${useHavenLayer ? '6. Use metadataGraph for fast queries (50-100ms)' : ''}
${useLLM ? '6. Use orchestrator.processRequest for LLM calls' : ''}

Return ONLY the complete updated JavaScript code for the service.
No explanations before or after the code.`;

        const response = await orchestrator.processRequest({
          action: 'llm/invoke',
          orgId: 'platform',
          userId: input._actor || 'developer',
          body: {
            systemPrompt: 'You are an expert JavaScript developer implementing services for the Servient platform. Follow established patterns. Return ONLY code, no explanations.',
            userPrompt: implementationPrompt,
            temperature: 0.3,
            maxTokens: 8000
          }
        });

        const implementedCode = response.response;

        // Extract code from markdown if present
        const codeMatch = implementedCode.match(/```(?:javascript|js)?\n([\s\S]*?)\n```/);
        const cleanCode = codeMatch ? codeMatch[1] : implementedCode;

        // Save the implemented code
        await fs.writeFile(servicePath, cleanCode, 'utf-8');

        // Extract process method preview
        const processMethodMatch = cleanCode.match(/async process\([^)]*\)[\s\S]*?\n  \}/);
        const processPreview = processMethodMatch
          ? processMethodMatch[0].substring(0, 500)
          : 'Process method implemented';

        return {
          success: true,
          serviceName,
          file: `src/services/${serviceName}.js`,
          codeSize: `${(cleanCode.length / 1024).toFixed(1)} KB`,
          processMethodPreview,
          configuration: {
            havenLayer: useHavenLayer,
            llmIntegration: useLLM
          },
          nextSteps: [
            'Review the code in VS Code',
            'Run test_service to validate',
            'Test manually with sample data',
            'Restart platform: npm run dev'
          ]
        };

      } catch (error) {
        throw new Error(`Failed to implement service logic: ${error.message}`);
      }
    }
  },

  {
    name: 'add_helper_methods',
    description: 'Add utility/helper methods to a service for complex logic. Keeps the process() method clean and readable.',
    input_schema: {
      type: 'object',
      properties: {
        serviceName: {
          type: 'string',
          description: 'Name of the service'
        },
        methods: {
          type: 'array',
          description: 'Helper methods to add',
          items: {
            type: 'object',
            properties: {
              name: { type: 'string', description: 'Method name' },
              description: { type: 'string', description: 'What the method does' },
              parameters: { type: 'array', items: { type: 'string' }, description: 'Parameter names' }
            },
            required: ['name', 'description']
          }
        }
      },
      required: ['serviceName', 'methods']
    },
    handler: async (orchestrator, input) => {
      const { serviceName, methods } = input;

      try {
        const servicePath = path.join(process.cwd(), 'src/services', `${serviceName}.js`);
        let existingCode = await fs.readFile(servicePath, 'utf-8');

        const helperPrompt = `
Add helper methods to this service:

EXISTING CODE:
\`\`\`javascript
${existingCode}
\`\`\`

HELPER METHODS TO ADD:
${methods.map(m => `
- ${m.name}(${(m.parameters || []).join(', ')})
  ${m.description}
`).join('\n')}

Add these methods to the class, following existing code style.
Return the complete updated code.`;

        const response = await orchestrator.processRequest({
          action: 'llm/invoke',
          orgId: 'platform',
          userId: input._actor || 'developer',
          body: {
            systemPrompt: 'Add helper methods to the service class. Return ONLY the complete updated code.',
            userPrompt: helperPrompt,
            temperature: 0.3,
            maxTokens: 8000
          }
        });

        const updatedCode = response.response;
        const codeMatch = updatedCode.match(/```(?:javascript|js)?\n([\s\S]*?)\n```/);
        const cleanCode = codeMatch ? codeMatch[1] : updatedCode;

        await fs.writeFile(servicePath, cleanCode, 'utf-8');

        return {
          success: true,
          serviceName,
          methodsAdded: methods.map(m => m.name),
          file: `src/services/${serviceName}.js`
        };

      } catch (error) {
        throw new Error(`Failed to add helper methods: ${error.message}`);
      }
    }
  }
];

/**
 * Extract section from guide
 */
function extractSection(guide, sectionTitle) {
  const regex = new RegExp(`### \\d+\\..*${sectionTitle}([\\s\\S]*?)(?=###|$)`);
  const match = guide.match(regex);
  if (match && match[1]) {
    return match[1].trim().substring(0, 3000);
  }
  return 'No specific patterns found. Use standard best practices.';
}
