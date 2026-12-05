/**
 * ReAct Decision JSON Schema for AI-as-Controller Pattern
 *
 * This schema defines the exact structure for ReAct (Reasoning + Acting) decisions
 * that Claude generates when dynamically orchestrating tool calls for complex queries.
 *
 * Used with Claude Structured Outputs to guarantee 100% valid decision contracts.
 *
 * Architecture: AI-as-Controller with ReAct pattern
 * Pattern: Same as IntentIRSchema.js for metadata analysis
 */

export const ReActDecisionSchema = {
  type: "object",
  description: "ReAct decision contract - either a tool call or final answer",
  additionalProperties: false,
  properties: {
    action: {
      type: "string",
      enum: ["tool_call", "final_answer"],
      description: "Type of action: invoke a tool or provide final answer"
    },
    thought: {
      type: "string",
      description: "Reasoning about what to do next - explain your strategy"
    },
    tool: {
      type: "string",
      description: "Tool ID to invoke (e.g., 'analysis/objectAutomation', 'haven/query')"
    },
    params: {
      type: "object",
      description: "Parameters to pass to the tool",
      additionalProperties: true
    },
    answer: {
      type: "string",
      description: "Final answer with insights and recommendations (markdown supported)"
    },
    confidence: {
      type: "number",
      description: "Confidence score between 0 and 1"
    },
    reasoning: {
      type: "string",
      description: "Detailed reasoning for the decision or answer"
    }
  },
  required: ["action", "thought"]
};

/**
 * Tool Call Example - When AI needs more data
 */
export const ToolCallExample = {
  action: "tool_call",
  thought: "I need to find all workflows on the Lead object to answer this question about Lead automation",
  tool: "analysis/objectAutomation",
  params: {
    objectName: "Lead"
  },
  confidence: 0.85
};

/**
 * Final Answer Example - When AI has enough information
 */
export const FinalAnswerExample = {
  action: "final_answer",
  answer: "Based on my analysis, there are 41 active workflows on the Lead object. The most complex ones are:\n1. Lead Assignment (15 criteria)\n2. Lead Qualification Flow (8 actions)\n3. Lead Scoring Update (cross-object references to Account)",
  confidence: 0.92
};

/**
 * Haven Query Tool Call Example
 */
export const HavenQueryExample = {
  action: "tool_call",
  thought: "I need to query the graph database to find all fields referenced by this workflow",
  tool: "haven/query",
  params: {
    aql: "FOR edge IN org_@orgId_edges FILTER edge._from == @workflowId RETURN edge",
    bindVars: {
      workflowId: "workflows/Lead_Assignment"
    }
  },
  confidence: 0.78
};

/**
 * Search Tool Call Example
 */
export const SearchExample = {
  action: "tool_call",
  thought: "I need to search across all metadata types for references to this field",
  tool: "analysis/search",
  params: {
    searchTerm: "Lead.Status",
    metadataTypes: ["workflows", "flows", "validation_rules"]
  },
  confidence: 0.90
};
