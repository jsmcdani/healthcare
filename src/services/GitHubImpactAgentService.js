/**
 * GitHub Impact Agent Service - Context-Aware Metadata Change Intelligence
 *
 * AI-powered agent using Claude SDK for natural language impact analysis
 * Analyzes Salesforce metadata changes from GitHub snapshots, computes blast radius,
 * scores risk, and provides actionable remediation recommendations.
 *
 * Integrates with ServientOrchestrator for unified service management
 */

import Anthropic from '@anthropic-ai/sdk';
import { Octokit } from '@octokit/rest';
import { v4 as uuidv4 } from 'uuid';
import { Logger } from '../utils/logger.js';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class GitHubImpactAgentService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.logger = new Logger('GitHubImpactAgent');

    // Initialize Claude SDK (uses ANTHROPIC_API_KEY from .env)
    this.claude = new Anthropic({
      apiKey: process.env.ANTHROPIC_API_KEY
    });

    // Initialize GitHub API (for Git snapshot access only)
    this.octokit = new Octokit({
      auth: process.env.GITHUB_TOKEN
    });

    // Conversation sessions for context continuity
    this.sessions = new Map(); // sessionId → { history: [], context: {} }

    // Schema context (loaded once at startup)
    this.schemaContext = null;

    // System prompt template (loaded from file)
    this.systemPromptTemplate = null;

    // GitHub repo context
    this.githubContext = {
      owner: process.env.GITHUB_OWNER || 'jsmcdani',
      repos: [] // Will be populated with customer repos
    };

    // Performance metrics
    this.metrics = {
      queries: 0,
      errors: 0,
      avgResponseTime: 0,
      snapshotsAnalyzed: 0
    };

    this.logger.info('GitHub Impact Agent initialized with Claude SDK');
  }

  /**
   * Initialize service (called by orchestrator)
   */
  async initialize() {
    try {
      // Load system prompt template from file
      await this.loadSystemPromptTemplate();

      // Load schema context from ArangoDB
      await this.loadSchemaContext();

      // Ensure required collections exist
      await this.ensureCollections();

      this.logger.info('GitHub Impact Agent service initialized successfully');
      return true;
    } catch (error) {
      this.logger.error('Failed to initialize GitHub Impact Agent:', error);
      return false;
    }
  }

  /**
   * Load system prompt template from file
   */
  async loadSystemPromptTemplate() {
    try {
      const promptPath = path.join(__dirname, '../prompts/service/GitHubImpactAgentService/system_prompt.md');
      this.systemPromptTemplate = await fs.readFile(promptPath, 'utf-8');
      this.logger.info('System prompt template loaded successfully');
    } catch (error) {
      this.logger.error('Failed to load system prompt template:', error);
      // Fallback to basic prompt
      this.systemPromptTemplate = 'You are a GitHub Impact Agent for Salesforce metadata change analysis.\n\n{{SESSION_CONTEXT}}\n\n{{SCHEMA_CONTEXT}}';
    }
  }

  /**
   * Ensure required ArangoDB collections exist
   */
  async ensureCollections() {
    const db = this.orchestrator.db;
    const requiredCollections = [
      { name: 'MetadataObject', type: 'document' },
      { name: 'MetadataSnapshot', type: 'document' },
      { name: 'MetadataChange', type: 'document' },
      { name: 'ImpactAnalysis', type: 'document' },
      { name: 'USES_FIELD', type: 'edge' },
      { name: 'DISPLAYS', type: 'edge' },
      { name: 'CALLS_ENDPOINT', type: 'edge' },
      { name: 'TRIGGERS_ON', type: 'edge' }
    ];

    for (const col of requiredCollections) {
      try {
        const collection = db.collection(col.name);
        await collection.get();
        this.logger.debug(`Collection ${col.name} exists`);
      } catch (error) {
        if (error.code === 404 || error.errorNum === 1203) {
          // Create collection
          if (col.type === 'edge') {
            await db.createEdgeCollection(col.name);
          } else {
            await db.createCollection(col.name);
          }
          this.logger.info(`Created collection: ${col.name}`);
        } else {
          throw error;
        }
      }
    }
  }

  /**
   * Load full schema context from ArangoDB
   */
  async loadSchemaContext() {
    try {
      this.logger.info('Loading metadata schema context...');
      const db = this.orchestrator.db;

      const collections = await db.collections();
      const schema = {
        collections: {},
        relationships: [],
        indexes: {},
        metadataTypes: []
      };

      // Focus on metadata collections (change tracking + Haven Layer)
      const metadataCollections = [
        // Change tracking collections
        'MetadataObject',
        'MetadataSnapshot',
        'MetadataChange',
        'ImpactAnalysis',
        'organizations',
        // Haven Layer collections (metadata cache)
        'metadata_objects',
        'metadata_fields',
        'metadata_flows',
        'metadata_workflows',
        'metadata_apex',
        'metadata_validation_rules',
        'metadata_page_layouts',
        'metadata_record_types',
        // Edge collections for relationships
        'object_relationships',
        'field_references',
        'USES_FIELD',
        'DISPLAYS',
        'CALLS_ENDPOINT',
        'TRIGGERS_ON'
      ];

      for (const collection of collections) {
        const name = collection.name;
        if (!metadataCollections.includes(name) && !name.startsWith('_')) {
          continue;
        }

        // Get sample document to infer schema
        const cursor = await db.query(
          `FOR doc IN ${name} LIMIT 1 RETURN doc`
        );
        const sample = await cursor.next();

        if (sample) {
          schema.collections[name] = {
            name,
            type: collection.type === 3 ? 'edge' : 'document',
            sampleStructure: this.getStructure(sample),
            indexes: await this.getCollectionIndexes(name)
          };
        }

        // Track relationships from edge collections
        if (collection.type === 3) {
          schema.relationships.push({
            collection: name,
            from: sample?._from?.split('/')[0],
            to: sample?._to?.split('/')[0]
          });
        }
      }

      // Load metadata type taxonomy
      schema.metadataTypes = await this.loadMetadataTypes();

      this.schemaContext = this.formatSchemaForClaude(schema);
      this.logger.info(`Schema context loaded: ${Object.keys(schema.collections).length} collections`);

      return this.schemaContext;

    } catch (error) {
      this.logger.error('Failed to load schema:', error);
      return 'Schema loading failed - operating in limited mode';
    }
  }

  /**
   * Load metadata type taxonomy from database
   */
  async loadMetadataTypes() {
    try {
      const db = this.orchestrator.db;
      const cursor = await db.query(`
        FOR m IN MetadataObject
          COLLECT type = m.type
          AGGREGATE count = COUNT(1)
          SORT count DESC
          RETURN { type, count }
      `);
      return await cursor.all();
    } catch (error) {
      return [];
    }
  }

  /**
   * Extract structure from sample document
   */
  getStructure(obj, depth = 0) {
    if (depth > 2) return '...';

    if (Array.isArray(obj)) {
      return [obj.length > 0 ? this.getStructure(obj[0], depth + 1) : 'any'];
    }

    if (obj && typeof obj === 'object') {
      const structure = {};
      for (const [key, value] of Object.entries(obj)) {
        structure[key] = typeof value === 'object'
          ? this.getStructure(value, depth + 1)
          : typeof value;
      }
      return structure;
    }

    return typeof obj;
  }

  /**
   * Get indexes for a collection
   */
  async getCollectionIndexes(collectionName) {
    try {
      const db = this.orchestrator.db;
      const collection = db.collection(collectionName);
      const indexes = await collection.indexes();
      return indexes.map(idx => ({
        type: idx.type,
        fields: idx.fields,
        unique: idx.unique
      }));
    } catch (error) {
      return [];
    }
  }

  /**
   * Format schema in Claude-friendly format
   */
  formatSchemaForClaude(schema) {
    let formatted = '# Salesforce Metadata Graph Schema\n\n';

    formatted += '## Collections\n\n';
    for (const [name, info] of Object.entries(schema.collections)) {
      formatted += `### ${name} (${info.type})\n`;
      formatted += 'json\n';
      formatted += JSON.stringify(info.sampleStructure, null, 2);
      formatted += '\n\n\n';

      if (info.indexes.length > 0) {
        formatted += 'Indexes: ' + info.indexes.map(idx =>
          `${idx.type} on [${idx.fields.join(', ')}]${idx.unique ? ' (unique)' : ''}`
        ).join(', ') + '\n\n';
      }
    }

    if (schema.relationships.length > 0) {
      formatted += '## Relationships (Graph Edges)\n\n';
      for (const rel of schema.relationships) {
        formatted += `- ${rel.collection}: ${rel.from} → ${rel.to}\n`;
      }
      formatted += '\n';
    }

    if (schema.metadataTypes.length > 0) {
      formatted += '## Metadata Types (from Salesforce)\n\n';
      for (const type of schema.metadataTypes.slice(0, 20)) {
        formatted += `- ${type.type}: ${type.count} objects\n`;
      }
      formatted += '\n';
    }

    return formatted;
  }

  /**
   * Get system prompt with full context
   */
  getSystemPrompt(sessionContext = {}) {
    // Build session context section
    let sessionContextText = '';
    if (sessionContext.org) {
      sessionContextText += `- Organization: ${sessionContext.org}\n`;
    } else {
      sessionContextText += '- Organization: Not specified\n';
    }
    if (sessionContext.customer) {
      sessionContextText += `- Customer: ${sessionContext.customer}\n`;
    }
    if (sessionContext.repo) {
      sessionContextText += `- GitHub Repo: ${sessionContext.repo}\n`;
    }

    // Replace template variables
    return this.systemPromptTemplate
      .replace('{{SESSION_CONTEXT}}', sessionContextText)
      .replace('{{SCHEMA_CONTEXT}}', this.schemaContext || 'Schema loading...');
  }

  /**
   * Handle a natural language query with Claude tool calling
   */
  async handleQuery(query, sessionContext = {}) {
    const startTime = Date.now();
    const sessionId = sessionContext.sessionId || uuidv4();

    try {
      // Get or create session
      if (!this.sessions.has(sessionId)) {
        this.sessions.set(sessionId, {
          history: [],
          context: sessionContext,
          createdAt: new Date()
        });
      }

      const session = this.sessions.get(sessionId);

      // Add user query to history
      session.history.push({
        role: 'user',
        content: query
      });

      // Call Claude with tools (uses Claude Sonnet 4 from .env)
      const response = await this.claude.messages.create({
        model: process.env.DEFAULT_MODEL_CLAUDE || 'claude-sonnet-4-20250514',
        max_tokens: 4096,
        system: this.getSystemPrompt(sessionContext),
        messages: session.history,
        tools: this.getTools()
      });

      // Process tool calls
      const result = await this.processResponse(response, sessionContext);

      // Add assistant response to history
      session.history.push({
        role: 'assistant',
        content: result.content
      });

      // Update metrics
      this.metrics.queries++;
      const responseTime = Date.now() - startTime;
      this.metrics.avgResponseTime =
        (this.metrics.avgResponseTime * (this.metrics.queries - 1) + responseTime) / this.metrics.queries;

      return {
        success: true,
        sessionId,
        result: result.data,
        reasoning: result.reasoning,
        responseTime,
        stopReason: response.stop_reason
      };

    } catch (error) {
      this.logger.error('Query failed:', error);
      this.metrics.errors++;

      return {
        success: false,
        error: error.message,
        responseTime: Date.now() - startTime
      };
    }
  }

  /**
   * Define tools available to Claude
   */
  getTools() {
    return [
      {
        name: 'fetchGitHubSnapshot',
        description: 'Retrieve Salesforce metadata snapshot from GitHub repository for a specific org and date',
        input_schema: {
          type: 'object',
          properties: {
            customer: { type: 'string', description: 'Customer ID (e.g., "cscsw")' },
            org: { type: 'string', enum: ['prod', 'uat', 'dev'], description: 'Org alias (prod, uat, dev)' },
            date: { type: 'string', description: 'Snapshot date in YYYY-MM-DD format (default: today)' }
          },
          required: ['customer', 'org']
        }
      },
      {
        name: 'compareSnapshots',
        description: 'Compare two metadata snapshots to detect changes',
        input_schema: {
          type: 'object',
          properties: {
            customer: { type: 'string' },
            org: { type: 'string' },
            fromDate: { type: 'string' },
            toDate: { type: 'string' }
          },
          required: ['customer', 'org', 'fromDate', 'toDate']
        }
      },
      {
        name: 'computeBlastRadius',
        description: 'Traverse dependency graph to compute blast radius',
        input_schema: {
          type: 'object',
          properties: {
            metadataId: { type: 'string' },
            org: { type: 'string' },
            maxDepth: { type: 'number' }
          },
          required: ['metadataId', 'org']
        }
      },
      {
        name: 'scoreRisk',
        description: 'Calculate risk score (1-10) for a metadata change',
        input_schema: {
          type: 'object',
          properties: {
            changeId: { type: 'string' },
            blastRadius: { type: 'object' }
          },
          required: ['changeId']
        }
      },
      {
        name: 'generateRemediation',
        description: 'Generate remediation recommendations',
        input_schema: {
          type: 'object',
          properties: {
            changeId: { type: 'string' },
            impactAnalysisId: { type: 'string' }
          },
          required: ['changeId']
        }
      },
      {
        name: 'getRecentChanges',
        description: 'Query recent metadata changes',
        input_schema: {
          type: 'object',
          properties: {
            org: { type: 'string' },
            hoursAgo: { type: 'number' },
            metadataType: { type: 'string' },
            changeType: { type: 'string' }
          },
          required: ['org']
        }
      },
      {
        name: 'executeAQL',
        description: 'Execute custom AQL query',
        input_schema: {
          type: 'object',
          properties: {
            query: { type: 'string' },
            bindVars: { type: 'object' }
          },
          required: ['query']
        }
      }
    ];
  }

  /**
   * Process Claude's response and execute tool calls
   */
  async processResponse(response, sessionContext) {
    let reasoning = '';
    let toolResults = [];

    // Extract text content and tool uses
    for (const block of response.content) {
      if (block.type === 'text') {
        reasoning += block.text + '\n';
      } else if (block.type === 'tool_use') {
        const toolResult = await this.executeTool(block.name, block.input, sessionContext);
        toolResult.tool_use_id = block.id; // Use the ID from Claude's tool_use block
        toolResults.push(toolResult);
      }
    }

    // If we had tool calls, continue conversation
    if (toolResults.length > 0) {
      const finalResponse = await this.continueWithToolResults(
        response,
        toolResults,
        sessionContext
      );

      return {
        content: finalResponse.content,
        data: toolResults,
        reasoning: reasoning + '\n' + finalResponse.text
      };
    }

    return {
      content: reasoning,
      data: null,
      reasoning
    };
  }

  /**
   * Continue conversation with tool results
   */
  async continueWithToolResults(initialResponse, toolResults, sessionContext) {
    const session = this.sessions.get(sessionContext.sessionId || 'default');

    // Add assistant's response with tool uses
    session.history.push({
      role: 'assistant',
      content: initialResponse.content
    });

    // Add tool results
    session.history.push({
      role: 'user',
      content: toolResults.map(result => ({
        type: 'tool_result',
        tool_use_id: result.tool_use_id,
        content: JSON.stringify(result.result)
      }))
    });

    // Get Claude's final response
    const finalResponse = await this.claude.messages.create({
      model: process.env.DEFAULT_MODEL_CLAUDE || 'claude-sonnet-4-20250514',
      max_tokens: 4096,
      system: this.getSystemPrompt(sessionContext),
      messages: session.history
    });

    let text = '';
    for (const block of finalResponse.content) {
      if (block.type === 'text') {
        text += block.text;
      }
    }

    return {
      content: finalResponse.content,
      text
    };
  }

  /**
   * Execute a tool call
   */
  async executeTool(toolName, input, sessionContext) {
    this.logger.debug(`Executing tool: ${toolName}`, input);

    try {
      let result;

      switch (toolName) {
        case 'fetchGitHubSnapshot':
          result = await this.toolFetchGitHubSnapshot(input);
          break;
        case 'compareSnapshots':
          result = await this.toolCompareSnapshots(input);
          break;
        case 'computeBlastRadius':
          result = await this.toolComputeBlastRadius(input);
          break;
        case 'scoreRisk':
          result = await this.toolScoreRisk(input);
          break;
        case 'generateRemediation':
          result = await this.toolGenerateRemediation(input);
          break;
        case 'getRecentChanges':
          result = await this.toolGetRecentChanges(input);
          break;
        case 'executeAQL':
          result = await this.toolExecuteAQL(input);
          break;
        default:
          throw new Error(`Unknown tool: ${toolName}`);
      }

      return {
        tool_use_id: uuidv4(),
        result
      };

    } catch (error) {
      this.logger.error(`Tool execution failed: ${toolName}`, error);
      return {
        tool_use_id: uuidv4(),
        result: {
          error: error.message
        }
      };
    }
  }

  /**
   * Tool: Fetch GitHub snapshot
   */
  async toolFetchGitHubSnapshot(input) {
    const { customer, org, date = new Date().toISOString().split('T')[0] } = input;
    const repoName = `${customer}-metadata`;

    try {
      const path = `snapshots/${org}/${date}`;
      const { data: contents } = await this.octokit.repos.getContent({
        owner: this.githubContext.owner,
        repo: repoName,
        path
      });

      const files = Array.isArray(contents) ? contents : [contents];

      return {
        success: true,
        snapshot: {
          customer,
          org,
          date,
          path,
          fileCount: files.length,
          files: files.map(f => ({ name: f.name, size: f.size, path: f.path }))
        }
      };

    } catch (error) {
      if (error.status === 404) {
        return {
          success: false,
          error: `Snapshot not found for ${customer}/${org} on ${date}`
        };
      }
      throw error;
    }
  }

  /**
   * Tool: Compare snapshots
   */
  async toolCompareSnapshots(input) {
    const { customer, org, fromDate, toDate } = input;
    const db = this.orchestrator.db;

    const query = `
      FOR change IN MetadataChange
        FILTER change.customer == @customer
        AND change.org == @org
        AND change.fromSnapshot == @fromDate
        AND change.toSnapshot == @toDate
        COLLECT changeType = change.changeType
        AGGREGATE count = COUNT(1)
        RETURN { changeType, count }
    `;

    const cursor = await db.query(query, { customer, org, fromDate, toDate });
    const changes = await cursor.all();

    return {
      success: true,
      comparison: {
        from: fromDate,
        to: toDate,
        summary: changes,
        totalChanges: changes.reduce((sum, c) => sum + c.count, 0)
      }
    };
  }

  /**
   * Tool: Compute blast radius
   */
  async toolComputeBlastRadius(input) {
    const { metadataId, org, maxDepth = 2 } = input;
    const db = this.orchestrator.db;

    const query = `
      LET startNode = FIRST(
        FOR m IN MetadataObject
          FILTER m.orgId == @orgId
          AND (m._key == @metadataId OR m.name == @metadataId)
          RETURN m
      )

      FOR v, e, p IN 1..@maxDepth OUTBOUND startNode
        USES_FIELD, DISPLAYS, CALLS_ENDPOINT, TRIGGERS_ON
        RETURN {
          component: v.name,
          type: v.type,
          depth: LENGTH(p.edges),
          relationship: LAST(p.edges).type
        }
    `;

    const cursor = await db.query(query, { metadataId, orgId: org, maxDepth });
    const impacts = await cursor.all();

    return {
      success: true,
      blastRadius: {
        origin: metadataId,
        directImpacts: impacts.filter(i => i.depth === 1).length,
        transitiveImpacts: impacts.filter(i => i.depth > 1).length,
        totalImpacts: impacts.length,
        affectedComponents: impacts
      }
    };
  }

  /**
   * Tool: Get recent changes
   */
  async toolGetRecentChanges(input) {
    const { org, hoursAgo = 24, metadataType, changeType } = input;
    const db = this.orchestrator.db;

    let query = `
      FOR change IN MetadataChange
        FILTER change.orgId == @orgId
        AND change.detectedAt >= DATE_SUBTRACT(DATE_NOW(), @hoursAgo, "hours")
    `;

    const bindVars = { orgId: org, hoursAgo };

    if (metadataType) {
      query += ' AND change.metadataType == @metadataType';
      bindVars.metadataType = metadataType;
    }

    if (changeType) {
      query += ' AND change.changeType == @changeType';
      bindVars.changeType = changeType;
    }

    query += `
      SORT change.detectedAt DESC
      LIMIT 100
      RETURN change
    `;

    const cursor = await db.query(query, bindVars);
    const changes = await cursor.all();

    return {
      success: true,
      changes,
      count: changes.length
    };
  }

  /**
   * Tool: Score risk (placeholder - can be enhanced)
   */
  async toolScoreRisk(input) {
    const { changeId } = input;
    const db = this.orchestrator.db;

    const change = await db.query(
      'RETURN DOCUMENT(@changeId)',
      { changeId }
    ).then(c => c.next());

    if (!change) {
      throw new Error('Change not found');
    }

    // Basic heuristics
    const baseScores = {
      'CustomField.Removed': 9,
      'CustomField.TypeChanged': 8,
      'NamedCredential.Modified': 7,
      'Flow.Activated': 5,
      'ApexClass.Modified': 4,
      'CustomLabel.Modified': 2
    };

    const key = `${change.metadataType}.${change.changeType}`;
    const score = baseScores[key] || 3;
    const level = score >= 8 ? 'Critical' : score >= 6 ? 'High' : score >= 4 ? 'Medium' : 'Low';

    return {
      success: true,
      riskScore: {
        score,
        level,
        breakdown: {
          baseScore: baseScores[key] || 3
        }
      }
    };
  }

  /**
   * Tool: Generate remediation
   */
  async toolGenerateRemediation(input) {
    const { changeId } = input;
    const db = this.orchestrator.db;

    const change = await db.query(
      'RETURN DOCUMENT(@changeId)',
      { changeId }
    ).then(c => c.next());

    const recommendations = [];

    if (change.changeType === 'Removed') {
      recommendations.push({
        action: 'rollback_to_known_good',
        priority: 'Critical',
        description: 'Rollback to last known-good snapshot',
        automationAvailable: true
      });
    }

    recommendations.push({
      action: 'validate_in_sandbox',
      priority: 'High',
      description: 'Test in scratch org before deploying',
      automationAvailable: true
    });

    return {
      success: true,
      remediation: {
        changeId,
        recommendations,
        automatedActions: recommendations.filter(r => r.automationAvailable).length
      }
    };
  }

  /**
   * Tool: Execute AQL query
   */
  async toolExecuteAQL(input) {
    const { query, bindVars = {} } = input;
    const db = this.orchestrator.db;

    const cursor = await db.query(query, bindVars);
    const results = await cursor.all();

    return {
      success: true,
      results,
      count: results.length
    };
  }

  /**
   * Get service health metrics
   */
  getHealth() {
    return {
      status: 'healthy',
      metrics: this.metrics,
      sessions: this.sessions.size,
      schemaLoaded: !!this.schemaContext
    };
  }
}
