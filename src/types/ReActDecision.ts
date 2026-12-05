/**
 * ReAct Decision TypeScript Interfaces
 *
 * Manual TypeScript definitions for ReAct (Reasoning + Acting) decisions.
 * These types are manually maintained (not auto-generated from JSON Schema).
 *
 * Companion to: src/schemas/ReActDecisionSchema.js
 * Architecture: AI-as-Controller with ReAct pattern
 */

/**
 * Action types for ReAct decisions
 */
export type ReActActionType = "tool_call" | "final_answer";

/**
 * Available tool categories for ReAct execution
 */
export type ToolCategory =
  | "cache"
  | "haven"
  | "compute"
  | "format"
  | "analysis"
  | "api";

/**
 * Base ReAct Decision - common fields
 */
export interface ReActDecisionBase {
  action: ReActActionType;
  confidence?: number;
}

/**
 * Tool Call Decision - AI requests to invoke a tool
 */
export interface ToolCallDecision extends ReActDecisionBase {
  action: "tool_call";
  thought: string;
  tool: string;
  params?: Record<string, unknown>;
}

/**
 * Final Answer Decision - AI provides completed response
 */
export interface FinalAnswerDecision extends ReActDecisionBase {
  action: "final_answer";
  answer: string;
}

/**
 * Union type for all ReAct decisions
 */
export type ReActDecision = ToolCallDecision | FinalAnswerDecision;

/**
 * Type guard for tool call decisions
 */
export function isToolCall(decision: ReActDecision): decision is ToolCallDecision {
  return decision.action === "tool_call";
}

/**
 * Type guard for final answer decisions
 */
export function isFinalAnswer(decision: ReActDecision): decision is FinalAnswerDecision {
  return decision.action === "final_answer";
}

/**
 * Observation from tool execution
 */
export interface ToolObservation {
  tool: string;
  params: Record<string, unknown>;
  result?: unknown;
  error?: string;
  executionTime?: number;
}

/**
 * ReAct execution trace entry
 */
export interface ReActTraceEntry {
  type: "thought" | "tool_call" | "tool_result" | "tool_error" | "final_answer" | "error";
  content?: string;
  step?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: string;
  timestamp: number;
}

/**
 * Complete ReAct execution result
 */
export interface ReActExecutionResult {
  success: boolean;
  answer: string | null;
  trace: ReActTraceEntry[];
  meta: ReActExecutionMeta;
}

/**
 * Execution metadata
 */
export interface ReActExecutionMeta {
  iterations: number;
  totalTime: number;
  toolCalls: number;
}

/**
 * ReAct execution context
 */
export interface ReActContext {
  orgId: string;
  userId?: string;
  orchestrator: unknown; // ServientOrchestrator
  cache?: unknown;
  llmService?: unknown;
  conversationHistory?: ConversationMessage[];
}

/**
 * Conversation message for chat context
 */
export interface ConversationMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

/**
 * Tool definition for AI prompting
 */
export interface ToolDefinition {
  id: string;
  description: string;
  category: ToolCategory;
  params: Record<string, ToolParam>;
}

/**
 * Tool parameter definition
 */
export interface ToolParam {
  type: string;
  required: boolean;
  description?: string;
  default?: unknown;
}
