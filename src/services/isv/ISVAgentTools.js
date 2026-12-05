/**
 * ISVAgentTools - Tool implementations for the Claude Agent SDK
 *
 * Provides tools for:
 * - read_file: Read files from the codebase to understand patterns
 * - write_file: Write generated code to sandbox directory
 * - list_files: Explore directory structure
 * - sandbox_execute: Test generated recipes in isolated environment
 * - github_fork: Create GitHub repository with generated app
 */

import { Logger } from '../../utils/logger.js';
import { Octokit } from '@octokit/rest';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class ISVAgentTools {
  constructor(options = {}) {
    this.logger = new Logger('ISVAgentTools');
    this.orchestrator = options.orchestrator;
    this.cache = options.cache;
    this.baseDir = options.baseDir || path.resolve(__dirname, '../../..');
    this.sandboxDir = options.sandboxDir || path.resolve(__dirname, '../../../sandbox');

    // Initialize GitHub API if token available
    if (process.env.GITHUB_TOKEN) {
      this.octokit = new Octokit({
        auth: process.env.GITHUB_TOKEN
      });
      this.githubOwner = process.env.GITHUB_OWNER || 'jsmcdani';
    }

    // Allowed directories for read operations (security)
    this.allowedReadDirs = [
      'src/services/metadata-analytics/config',
      'src/services/metadata-analytics/runtime',
      'config',
      'sandbox'
    ];

    // Allowed directories for write operations (sandbox only)
    this.allowedWriteDirs = [
      'sandbox'
    ];
  }

  /**
   * Set orchestrator after construction
   */
  setOrchestrator(orchestrator) {
    this.orchestrator = orchestrator;
  }

  /**
   * Set cache after construction
   */
  setCache(cache) {
    this.cache = cache;
  }

  /**
   * Ensure sandbox directory exists
   */
  async ensureSandboxDir() {
    try {
      await fs.mkdir(this.sandboxDir, { recursive: true });
      await fs.mkdir(path.join(this.sandboxDir, 'apps'), { recursive: true });
      await fs.mkdir(path.join(this.sandboxDir, 'test-data'), { recursive: true });
      this.logger.info('Sandbox directory structure created');
    } catch (error) {
      this.logger.warn('Could not create sandbox directory:', error.message);
    }
  }

  /**
   * Get tool definitions for Claude API
   */
  getToolDefinitions() {
    return [
      {
        name: 'read_file',
        description: 'Read a file from the Servient codebase to understand patterns. Use this to read example motif.json, intents.json, recipes, and step handlers before generating new ones.',
        input_schema: {
          type: 'object',
          properties: {
            path: {
              type: 'string',
              description: 'File path relative to project root (e.g., "src/services/metadata-analytics/config/apps/permissions/motif.json")'
            }
          },
          required: ['path']
        }
      },
      {
        name: 'write_file',
        description: 'Write generated code or config to the sandbox directory. All writes are restricted to the sandbox for safety.',
        input_schema: {
          type: 'object',
          properties: {
            path: {
              type: 'string',
              description: 'File path within sandbox (e.g., "sandbox/apps/{sessionId}/config/motif.json")'
            },
            content: {
              type: 'string',
              description: 'File content to write'
            }
          },
          required: ['path', 'content']
        }
      },
      {
        name: 'list_files',
        description: 'List files in a directory to discover available patterns and examples.',
        input_schema: {
          type: 'object',
          properties: {
            path: {
              type: 'string',
              description: 'Directory path relative to project root'
            },
            pattern: {
              type: 'string',
              description: 'Optional glob pattern like "*.json" or "*.js"'
            }
          },
          required: ['path']
        }
      },
      {
        name: 'sandbox_execute',
        description: 'Execute a generated recipe in the isolated sandbox environment to test it works correctly.',
        input_schema: {
          type: 'object',
          properties: {
            sessionId: {
              type: 'string',
              description: 'The guide session ID'
            },
            recipeId: {
              type: 'string',
              description: 'Recipe ID to execute'
            },
            testInput: {
              type: 'object',
              description: 'Test input parameters for the recipe'
            },
            testQuery: {
              type: 'string',
              description: 'Natural language query to test intent matching'
            }
          },
          required: ['sessionId']
        }
      },
      {
        name: 'github_fork',
        description: 'Create a GitHub repository with the generated app code. Creates a complete repo structure with configs, handlers, and documentation.',
        input_schema: {
          type: 'object',
          properties: {
            sessionId: {
              type: 'string',
              description: 'The guide session ID'
            },
            appId: {
              type: 'string',
              description: 'App ID for the repository name'
            },
            description: {
              type: 'string',
              description: 'Repository description'
            },
            visibility: {
              type: 'string',
              enum: ['public', 'private'],
              description: 'Repository visibility (default: private)'
            }
          },
          required: ['sessionId', 'appId']
        }
      }
    ];
  }

  /**
   * Execute a tool by name
   */
  async execute(toolName, input, sessionId) {
    this.logger.debug(`Executing tool: ${toolName}`, input);

    switch (toolName) {
      case 'read_file':
        return await this.readFile(input);
      case 'write_file':
        return await this.writeFile(input, sessionId);
      case 'list_files':
        return await this.listFiles(input);
      case 'sandbox_execute':
        return await this.sandboxExecute(input);
      case 'github_fork':
        return await this.githubFork(input);
      default:
        throw new Error(`Unknown tool: ${toolName}`);
    }
  }

  /**
   * Read file tool implementation
   */
  async readFile(input) {
    const { path: filePath } = input;

    // Security check - only allow reading from approved directories
    const isAllowed = this.allowedReadDirs.some(dir => filePath.startsWith(dir));
    if (!isAllowed) {
      // Allow sandbox reads
      if (!filePath.startsWith('sandbox')) {
        return { error: `Access denied: Cannot read from ${filePath}. Allowed: ${this.allowedReadDirs.join(', ')}` };
      }
    }

    try {
      const fullPath = path.resolve(this.baseDir, filePath);
      const content = await fs.readFile(fullPath, 'utf-8');
      return content;
    } catch (error) {
      if (error.code === 'ENOENT') {
        return { error: `File not found: ${filePath}` };
      }
      return { error: error.message };
    }
  }

  /**
   * Write file tool implementation
   */
  async writeFile(input, sessionId) {
    const { path: filePath, content } = input;

    // Security check - only allow writing to sandbox
    if (!filePath.startsWith('sandbox')) {
      return { error: 'Access denied: Can only write to sandbox directory' };
    }

    // Replace {sessionId} placeholder
    const resolvedPath = filePath.replace('{sessionId}', sessionId);

    try {
      const fullPath = path.resolve(this.baseDir, resolvedPath);
      const dir = path.dirname(fullPath);

      // Create directory if needed
      await fs.mkdir(dir, { recursive: true });

      // Write file
      await fs.writeFile(fullPath, content, 'utf-8');

      this.logger.info(`Wrote file: ${resolvedPath}`);
      return { success: true, path: resolvedPath };
    } catch (error) {
      return { error: error.message };
    }
  }

  /**
   * List files tool implementation
   */
  async listFiles(input) {
    const { path: dirPath, pattern } = input;

    // Security check
    const isAllowed = this.allowedReadDirs.some(dir => dirPath.startsWith(dir)) ||
                      dirPath.startsWith('sandbox');
    if (!isAllowed) {
      return { error: `Access denied: Cannot list ${dirPath}` };
    }

    try {
      const fullPath = path.resolve(this.baseDir, dirPath);
      const entries = await fs.readdir(fullPath, { withFileTypes: true });

      let files = entries.map(entry => ({
        name: entry.name,
        type: entry.isDirectory() ? 'directory' : 'file',
        path: `${dirPath}/${entry.name}`
      }));

      // Apply pattern filter if provided
      if (pattern) {
        const regex = new RegExp(pattern.replace('*', '.*').replace('?', '.'));
        files = files.filter(f => regex.test(f.name));
      }

      return { files };
    } catch (error) {
      if (error.code === 'ENOENT') {
        return { error: `Directory not found: ${dirPath}` };
      }
      return { error: error.message };
    }
  }

  /**
   * Sandbox execute tool implementation
   */
  async sandboxExecute(input) {
    const { sessionId, recipeId, testInput, testQuery } = input;

    try {
      // Read the generated artifacts from sandbox
      const sandboxPath = path.resolve(this.baseDir, `sandbox/apps/${sessionId}/config`);

      // Read motif
      let motif = null;
      try {
        const motifContent = await fs.readFile(path.join(sandboxPath, 'motif.json'), 'utf-8');
        motif = JSON.parse(motifContent);
      } catch (e) {
        return { error: 'motif.json not found in sandbox' };
      }

      // Read intents
      let intents = null;
      try {
        const intentsContent = await fs.readFile(path.join(sandboxPath, 'intents.json'), 'utf-8');
        intents = JSON.parse(intentsContent);
      } catch (e) {
        // Intents might not exist yet
      }

      // Read recipes
      let recipes = [];
      try {
        const recipesDir = path.join(sandboxPath, 'recipes');
        const recipeFiles = await fs.readdir(recipesDir);
        for (const file of recipeFiles) {
          if (file.endsWith('.json')) {
            const recipeContent = await fs.readFile(path.join(recipesDir, file), 'utf-8');
            recipes.push(JSON.parse(recipeContent));
          }
        }
      } catch (e) {
        // Recipes directory might not exist yet
      }

      // If we have an orchestrator with sandbox service, use it
      if (this.orchestrator?.isvServices?.sandbox) {
        const appContext = { motif, intents, recipes };

        if (testQuery) {
          // Test intent matching and recipe execution
          const result = await this.orchestrator.isvServices.sandbox.executeQuery(
            testQuery,
            appContext,
            { useMockData: true, sessionId }
          );
          return result;
        }

        if (recipeId) {
          // Execute specific recipe
          const recipe = recipes.find(r => r.id === recipeId);
          if (!recipe) {
            return { error: `Recipe not found: ${recipeId}` };
          }

          const result = await this.orchestrator.isvServices.sandbox.executeRecipeInSandbox(
            recipe,
            { ...testInput, useMockData: true }
          );
          return result;
        }

        // Validate artifacts
        const validation = await this.orchestrator.isvServices.sandbox.validateApp(appContext);
        return validation;
      }

      // Fallback: basic validation without full sandbox
      return {
        success: true,
        mode: 'basic_validation',
        motif: !!motif,
        intents: !!intents,
        recipesCount: recipes.length,
        message: 'Sandbox service not available, performed basic validation only'
      };

    } catch (error) {
      return { error: error.message };
    }
  }

  /**
   * GitHub fork tool implementation
   */
  async githubFork(input) {
    const { sessionId, appId, description, visibility = 'private' } = input;

    if (!this.octokit) {
      return { error: 'GitHub API not configured. Set GITHUB_TOKEN environment variable.' };
    }

    try {
      const sandboxPath = path.resolve(this.baseDir, `sandbox/apps/${sessionId}`);

      // Read all generated files from sandbox
      const files = await this.collectSandboxFiles(sandboxPath);

      if (files.length === 0) {
        return { error: 'No files found in sandbox to publish' };
      }

      // Create repository
      const repoName = `servient-app-${appId}`;
      let repo;

      try {
        const { data } = await this.octokit.repos.createForAuthenticatedUser({
          name: repoName,
          description: description || `Servient app: ${appId}`,
          private: visibility === 'private',
          auto_init: true
        });
        repo = data;
        this.logger.info(`Created GitHub repo: ${repo.full_name}`);
      } catch (error) {
        if (error.status === 422) {
          // Repo might already exist
          const { data } = await this.octokit.repos.get({
            owner: this.githubOwner,
            repo: repoName
          });
          repo = data;
          this.logger.info(`Using existing GitHub repo: ${repo.full_name}`);
        } else {
          throw error;
        }
      }

      // Get default branch's latest commit SHA
      const { data: ref } = await this.octokit.git.getRef({
        owner: this.githubOwner,
        repo: repoName,
        ref: `heads/${repo.default_branch}`
      });
      const latestCommitSha = ref.object.sha;

      // Create blobs for each file
      const blobs = [];
      for (const file of files) {
        const { data: blob } = await this.octokit.git.createBlob({
          owner: this.githubOwner,
          repo: repoName,
          content: file.content,
          encoding: 'utf-8'
        });
        blobs.push({
          path: file.path,
          mode: '100644',
          type: 'blob',
          sha: blob.sha
        });
      }

      // Add README
      const readmeContent = this.generateReadme(appId, description, files);
      const { data: readmeBlob } = await this.octokit.git.createBlob({
        owner: this.githubOwner,
        repo: repoName,
        content: readmeContent,
        encoding: 'utf-8'
      });
      blobs.push({
        path: 'README.md',
        mode: '100644',
        type: 'blob',
        sha: readmeBlob.sha
      });

      // Add package.json
      const packageJson = this.generatePackageJson(appId, description);
      const { data: pkgBlob } = await this.octokit.git.createBlob({
        owner: this.githubOwner,
        repo: repoName,
        content: JSON.stringify(packageJson, null, 2),
        encoding: 'utf-8'
      });
      blobs.push({
        path: 'package.json',
        mode: '100644',
        type: 'blob',
        sha: pkgBlob.sha
      });

      // Create tree
      const { data: tree } = await this.octokit.git.createTree({
        owner: this.githubOwner,
        repo: repoName,
        base_tree: latestCommitSha,
        tree: blobs
      });

      // Create commit
      const { data: commit } = await this.octokit.git.createCommit({
        owner: this.githubOwner,
        repo: repoName,
        message: `Initial app generated by Servient App Builder\n\nApp: ${appId}\nGenerated: ${new Date().toISOString()}`,
        tree: tree.sha,
        parents: [latestCommitSha]
      });

      // Update reference
      await this.octokit.git.updateRef({
        owner: this.githubOwner,
        repo: repoName,
        ref: `heads/${repo.default_branch}`,
        sha: commit.sha
      });

      return {
        success: true,
        repoName: repo.full_name,
        url: repo.html_url,
        cloneUrl: repo.clone_url,
        filesPublished: files.length + 2, // +2 for README and package.json
        commitSha: commit.sha
      };

    } catch (error) {
      this.logger.error('GitHub fork failed:', error);
      return { error: error.message };
    }
  }

  /**
   * Collect all files from sandbox directory
   */
  async collectSandboxFiles(sandboxPath, basePath = '') {
    const files = [];

    try {
      const entries = await fs.readdir(sandboxPath, { withFileTypes: true });

      for (const entry of entries) {
        const fullPath = path.join(sandboxPath, entry.name);
        const relativePath = basePath ? `${basePath}/${entry.name}` : entry.name;

        if (entry.isDirectory()) {
          const subFiles = await this.collectSandboxFiles(fullPath, relativePath);
          files.push(...subFiles);
        } else {
          const content = await fs.readFile(fullPath, 'utf-8');
          files.push({
            path: relativePath,
            content
          });
        }
      }
    } catch (error) {
      this.logger.debug('Could not read sandbox path:', error.message);
    }

    return files;
  }

  /**
   * Generate README for the app repository
   */
  generateReadme(appId, description, files) {
    const configFiles = files.filter(f => f.path.includes('config'));
    const srcFiles = files.filter(f => f.path.includes('src'));

    return `# ${appId}

${description || 'A Servient platform app'}

## Generated by Servient App Builder

This app was generated using the Servient App Builder with Claude AI assistance.

## Structure

\`\`\`
${files.map(f => f.path).join('\n')}
\`\`\`

## Configuration Files

${configFiles.length > 0 ? configFiles.map(f => `- \`${f.path}\``).join('\n') : 'No config files'}

## Custom Handlers

${srcFiles.length > 0 ? srcFiles.map(f => `- \`${f.path}\``).join('\n') : 'No custom handlers'}

## Installation

1. Clone this repository
2. Copy config files to your Servient installation:
   \`\`\`bash
   cp -r config/* /path/to/servient/config/apps/${appId}/
   \`\`\`
3. Restart Servient to load the new app

## Usage

After installation, the app will be available in the Servient platform.

---

*Generated: ${new Date().toISOString()}*
`;
  }

  /**
   * Generate package.json for the app
   */
  generatePackageJson(appId, description) {
    return {
      name: `servient-app-${appId}`,
      version: '1.0.0',
      description: description || `Servient platform app: ${appId}`,
      main: 'index.js',
      type: 'module',
      keywords: ['servient', 'salesforce', 'metadata', 'analytics'],
      author: 'Generated by Servient App Builder',
      license: 'MIT',
      engines: {
        node: '>=18.0.0'
      },
      peerDependencies: {
        'servient-platform': '*'
      }
    };
  }
}

// Singleton instance
let instance = null;

export function getISVAgentTools(options) {
  if (!instance) {
    instance = new ISVAgentTools(options);
  }
  return instance;
}

export default ISVAgentTools;
