/**
 * Token-Diet Prompt Optimizer for Servient Platform
 * Based on advanced LLM tuning playbook techniques
 */

// ---------- Profiles (tweaked for Salesforce workflows) ----------
export const PROFILES = Object.freeze({
  WORKFLOW_CONVERSION: Object.freeze({
    temperature: 0.1, top_p: 0.2, top_k: 1,
    presence_penalty: 0.0, frequency_penalty: 0.0,
    max_tokens: 8000, stop: ["\nEND", "```\n"],
    use_json_schema: true, seed: 42
  }),
  APEX_GENERATION: Object.freeze({
    temperature: 0.2, top_p: 0.3, top_k: 3,
    presence_penalty: 0.1, frequency_penalty: 0.1,
    max_tokens: 3000, stop: ["\n}", "END_CLASS"],
    use_json_schema: false
  }),
  DEBUG_ANALYSIS: Object.freeze({
    temperature: 0.3, top_p: 0.3, top_k: 1,
    presence_penalty: 0.0, frequency_penalty: 0.0,
    max_tokens: 2000, use_json_schema: true
  }),
  METADATA_REPAIR: Object.freeze({
    temperature: 0.1, top_p: 0.2, top_k: 1,
    presence_penalty: 0.0, frequency_penalty: 0.0,
    max_tokens: 800, use_json_schema: true
  })
});

// ---------- Salesforce-specific slot dictionary ----------
export const SALESFORCE_SLOTS = Object.freeze({
  // Objects
  "WorkflowRule": "OBJ.WF",
  "ValidationRule": "OBJ.VR", 
  "FlowDefinition": "OBJ.FLOW",
  "ApexClass": "OBJ.APEX",
  "ApexTrigger": "OBJ.TRIG",
  "CustomObject": "OBJ.COBJ",
  "CustomField": "OBJ.CFIELD",
  
  // APIs
  "Tooling API": "API.TOOL",
  "Metadata API": "API.META", 
  "REST API": "API.REST",
  "SOAP API": "API.SOAP",
  
  // Operations
  "Field Update": "ACT.FU",
  "Email Alert": "ACT.EMAIL",
  "Task Creation": "ACT.TASK",
  "Outbound Message": "ACT.MSG",
  
  // Elements
  "processType": "ELEM.PT",
  "processMetadataValues": "ELEM.PMV",
  "recordTriggerType": "ELEM.RTT",
  "assignments": "ELEM.ASSIGN",
  "actionCalls": "ELEM.ACTION",
  "decisions": "ELEM.DEC",
  "terminals": "ELEM.TERM",
  
  // Common phrases
  "deployment will fail": "FAIL.DEPLOY",
  "governor limits": "LIMIT.GOV", 
  "bulk operations": "PATTERN.BULK",
  "null pointer exception": "ERR.NPE",
  "SOQL queries": "QUERY.SOQL",
  "DML statements": "STMT.DML"
});

// ---------- Workflow-specific template IDs ----------
export const TEMPLATE_IDS = Object.freeze({
  "@WF:base@1": "Convert Salesforce Workflow Rule to deployable Flow XML",
  "@WF:validation@1": "Validate Flow XML structure and deployment requirements", 
  "@WF:repair@1": "Fix Flow XML validation errors with minimal changes",
  "@APEX:class@1": "Generate production-ready Apex class with error handling",
  "@APEX:test@1": "Generate comprehensive test class with 75%+ coverage",
  "@DEBUG:parse@1": "Parse debug logs and extract performance metrics",
  "@SCHEMA:flow@1": JSON.stringify({
    type: "object",
    required: ["success", "xml", "validation"],
    properties: {
      success: { type: "boolean" },
      xml: { type: "string" },
      validation: { 
        type: "object",
        properties: {
          isValid: { type: "boolean" },
          errors: { type: "array", items: { type: "string" }},
          warnings: { type: "array", items: { type: "string" }}
        }
      }
    }
  })
});

// ---------- Core helpers ----------
const isObj = (x) => x && typeof x === "object" && !Array.isArray(x);

// Enhanced token estimator for Salesforce content
export const estimateTokens = (s) => {
  const text = String(s);
  // Salesforce XML/JSON is more verbose, adjust ratio
  const baseTokens = Math.ceil(text.length / 3.5);
  // Add penalty for complex structures
  const xmlPenalty = (text.match(/<[^>]+>/g) || []).length * 0.2;
  const jsonPenalty = (text.match(/[{}[\]]/g) || []).length * 0.1;
  return Math.max(1, Math.ceil(baseTokens + xmlPenalty + jsonPenalty));
};

export const withinBudget = ({ prompt, profile, budgetTokens = 32000 }) =>
  estimateTokens(prompt) + (profile?.max_tokens ?? 0) <= budgetTokens;

// Salesforce-aware JSON minification
export const minifyJSON = (text) => {
  try { 
    const obj = JSON.parse(text);
    // Preserve certain Salesforce fields that need exact formatting
    return JSON.stringify(obj, (key, value) => {
      // Keep Salesforce ID formatting
      if (key.endsWith('Id') || key === 'Id') return value;
      // Keep formula expressions readable  
      if (key.includes('formula') || key.includes('Formula')) return value;
      return value;
    });
  }
  catch { return text.replace(/\s+/g, " ").trim(); }
};

// Apply Salesforce slot dictionary
export const compressSlots = (text, slots = SALESFORCE_SLOTS) => {
  if (!slots || !isObj(slots)) return { text, map: {} };
  let out = text;
  const map = {};
  
  // Sort by length (longest first) to avoid partial replacements
  const entries = Object.entries(slots).sort(([a], [b]) => b.length - a.length);
  
  for (const [phrase, token] of entries) {
    const re = new RegExp(escapeRegExp(phrase), "gi");
    out = out.replace(re, token);
    map[token] = phrase;
  }
  return { text: out, map };
};

export const expandSlots = (text, reverseMap) => {
  if (!reverseMap || !isObj(reverseMap)) return text;
  let out = text;
  for (const [token, phrase] of Object.entries(reverseMap)) {
    const re = new RegExp(escapeRegExp(token), "g");
    out = out.replace(re, phrase);
  }
  return out;
};

const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Enhanced delimiter system for complex Salesforce content
export const wrapSection = (label, content) => `<<<${label}>>>${content}<<<END_${label}>>>`;

// Workflow-specific prompt builder
export const buildWorkflowPrompt = ({
  templateIds = ["@WF:base@1"],
  workflowJson,
  schemaId = "@SCHEMA:flow@1", 
  constraints = [],
  examples = ""
}) => {
  const headers = templateIds.join(" ");
  const schema = TEMPLATE_IDS[schemaId];
  const minifiedWorkflow = typeof workflowJson === 'string' 
    ? minifyJSON(workflowJson) 
    : minifyJSON(JSON.stringify(workflowJson));
    
  const constraintText = constraints.length 
    ? `CONSTRAINTS:${constraints.map(c => `❌${c}`).join(",")}`
    : "";
    
  const parts = [
    headers,
    schema ? wrapSection("SCHEMA", schema) : "",
    wrapSection("WORKFLOW", minifiedWorkflow),
    constraintText ? wrapSection("CONSTRAINTS", constraintText) : "",
    examples ? wrapSection("EXAMPLES", examples) : ""
  ].filter(Boolean);
  
  return parts.join("\n");
};

// Enhanced request builder with Salesforce optimizations
export const buildOptimizedRequest = ({
  model,
  profile = PROFILES.WORKFLOW_CONVERSION,
  prompt,
  slots = SALESFORCE_SLOTS,
  budgetTokens = 32000,
  jsonSchema = null,
  useTemplateExpansion = true
}) => {
  // Expand template IDs first
  let expandedPrompt = prompt;
  if (useTemplateExpansion) {
    for (const [templateId, expansion] of Object.entries(TEMPLATE_IDS)) {
      expandedPrompt = expandedPrompt.replace(
        new RegExp(escapeRegExp(templateId), "g"), 
        expansion
      );
    }
  }
  
  // Then compress with slots
  const { text: compressed, map } = compressSlots(expandedPrompt, slots);
  
  const req = {
    model,
    prompt: compressed,
    ...profile,
    ...(jsonSchema ? { json_schema: jsonSchema } : {})
  };
  
  const tokenUsage = {
    prompt: estimateTokens(req.prompt),
    maxOutput: req.max_tokens,
    total: estimateTokens(req.prompt) + req.max_tokens
  };
  
  if (!withinBudget({ prompt: req.prompt, profile: req, budgetTokens })) {
    return { 
      ok: false, 
      code: "BUDGET", 
      detail: `Prompt exceeds token budget: ${tokenUsage.total}/${budgetTokens}`,
      ctx: tokenUsage
    };
  }
  
  return { 
    ok: true, 
    value: { request: req, reverseMap: map, tokenUsage } 
  };
};

// Enhanced postprocessing with Salesforce validation
export const postprocessWorkflowOutput = ({ 
  outputText, 
  reverseMap, 
  expectJSON = false,
  validateSalesforce = true 
}) => {
  const expanded = expandSlots(outputText, reverseMap);
  
  if (!expectJSON) {
    // For XML output, do basic Salesforce validation
    if (validateSalesforce && expanded.includes('<Flow')) {
      const issues = [];
      if (expanded.includes('<endpoints>')) {
        issues.push("Contains deployment-breaking <endpoints> element");
      }
      if (!expanded.includes('<processType>')) {
        issues.push("Missing required <processType> element");
      }
      if (issues.length > 0) {
        return { ok: false, code: "SF_VALIDATION", detail: issues.join("; "), ctx: { preview: expanded.slice(0, 300) }};
      }
    }
    return { ok: true, value: expanded };
  }
  
  try {
    const obj = JSON.parse(expanded);
    // Validate JSON structure for Salesforce responses
    if (validateSalesforce && obj.xml && !obj.xml.includes('<processType>')) {
      return { 
        ok: false, 
        code: "SF_MISSING_PROCESS_TYPE", 
        detail: "Generated XML missing processType",
        ctx: obj 
      };
    }
    return { ok: true, value: obj };
  } catch (e) {
    return { 
      ok: false, 
      code: "PARSE", 
      detail: e.message, 
      ctx: { preview: expanded.slice(0, 200) } 
    };
  }
};

// Workflow-specific micro sweep for optimal parameters
export const optimizeWorkflowGeneration = async ({ 
  llmCall, 
  workflowJson, 
  model,
  baseProfile = PROFILES.WORKFLOW_CONVERSION,
  grid = { 
    temperature: [0.0, 0.1, 0.2], 
    top_p: [0.1, 0.2, 0.3] 
  },
  slots = SALESFORCE_SLOTS
}) => {
  const prompt = buildWorkflowPrompt({ workflowJson });
  
  const combos = [];
  for (const t of grid.temperature) {
    for (const p of grid.top_p) {
      combos.push({ ...baseProfile, temperature: t, top_p: p });
    }
  }

  let best = { score: -Infinity, profile: null, result: null, tokenUsage: null };
  
  for (const prof of combos) {
    const reqResult = buildOptimizedRequest({ 
      model, 
      profile: prof, 
      prompt, 
      slots 
    });
    
    if (!reqResult.ok) continue;
    
    try {
      const llmOutput = await llmCall(reqResult.value.request);
      const processed = postprocessWorkflowOutput({
        outputText: llmOutput.text,
        reverseMap: reqResult.value.reverseMap,
        expectJSON: false,
        validateSalesforce: true
      });
      
      // Score based on validation success + token efficiency
      const score = processed.ok ? 100 : 0;
      const efficiencyBonus = Math.max(0, 50 - reqResult.value.tokenUsage.total / 100);
      const totalScore = score + efficiencyBonus;
      
      if (totalScore > best.score) {
        best = { 
          score: totalScore, 
          profile: prof, 
          result: processed,
          tokenUsage: reqResult.value.tokenUsage
        };
      }
    } catch (error) {
      console.warn(`LLM call failed for profile:`, prof, error);
      continue;
    }
  }
  
  return best;
};

// Integration with existing Servient LLMService
export const integrateLLMService = (llmService) => {
  const originalInvoke = llmService.invoke;
  
  llmService.invokeOptimized = async (orgId, userId, requestId, params) => {
    const {
      prompt,
      model,
      profile = PROFILES.WORKFLOW_CONVERSION,
      slots = SALESFORCE_SLOTS,
      budgetTokens = 32000,
      useOptimization = true
    } = params;
    
    if (!useOptimization) {
      return originalInvoke.call(llmService, orgId, userId, requestId, params);
    }
    
    const reqResult = buildOptimizedRequest({
      model,
      profile, 
      prompt,
      slots,
      budgetTokens
    });
    
    if (!reqResult.ok) {
      throw new Error(`${reqResult.code}: ${reqResult.detail}`);
    }
    
    const response = await originalInvoke.call(llmService, orgId, userId, requestId, {
      ...reqResult.value.request,
      provider: model.includes('claude') ? 'ANTHROPIC' : 'OPENAI'
    });
    
    if (response.success) {
      const processed = postprocessWorkflowOutput({
        outputText: response.result?.response || response.data,
        reverseMap: reqResult.value.reverseMap,
        expectJSON: false,
        validateSalesforce: true
      });
      
      return {
        ...response,
        result: {
          ...response.result,
          response: processed.ok ? processed.value : processed.detail,
          tokenUsage: reqResult.value.tokenUsage,
          optimized: true
        }
      };
    }
    
    return response;
  };
  
  return llmService;
};

export default {
  PROFILES,
  SALESFORCE_SLOTS,
  TEMPLATE_IDS,
  buildWorkflowPrompt,
  buildOptimizedRequest,
  postprocessWorkflowOutput,
  optimizeWorkflowGeneration,
  integrateLLMService,
  estimateTokens,
  compressSlots,
  expandSlots,
  minifyJSON,
  withinBudget
};