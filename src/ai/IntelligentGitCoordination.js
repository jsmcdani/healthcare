/**
 * Intelligent Git Coordination System
 * Advanced git operations with AI-driven conflict resolution and branch management
 */

import { Logger } from '../utils/logger.js';
import { execSync } from 'child_process';
import fs from 'fs/promises';
import path from 'path';

export class IntelligentGitCoordination {
  constructor(orchestrator, config = {}) {
    this.logger = new Logger('IntelligentGitCoordination');
    this.orchestrator = orchestrator;

    this.config = {
      autoMergeThreshold: 0.8, // Confidence threshold for auto-merging
      enableIntelligentConflictResolution: true,
      enableAutonomousBranching: true,
      enableSmartCommitAnalysis: true,
      claudeInstanceRole: config.claudeInstanceRole || 'development',
      ...config
    };

    this.branchStrategy = {
      feature: 'claude/feature/',
      hotfix: 'claude/hotfix/',
      autonomous: 'claude/autonomous/',
      collaboration: 'claude/collaboration/'
    };

    this.commitPatterns = {
      autonomous: /^(auto|feat|fix|perf|docs|test|refactor)\(.*\):.*🤖 Autonomous Claude/,
      collaboration: /Co-Authored-By: Claude/,
      critical: /\[CRITICAL\]|\[BREAKING\]/,
      testing: /test:|spec:|🧪/i
    };
  }

  /**
   * Initialize intelligent git coordination
   */
  async initialize() {
    this.logger.info('Initializing Intelligent Git Coordination System');

    try {
      // Setup git hooks for intelligent operations
      await this.setupIntelligentGitHooks();

      // Configure branch management
      await this.configureBranchManagement();

      // Initialize conflict resolution AI
      await this.initializeConflictResolutionAI();

      // Setup commit analysis
      await this.setupCommitAnalysis();

      this.logger.info('Intelligent Git Coordination initialized successfully');

      return {
        success: true,
        branchStrategy: this.branchStrategy,
        features: {
          intelligentConflictResolution: this.config.enableIntelligentConflictResolution,
          autonomousBranching: this.config.enableAutonomousBranching,
          smartCommitAnalysis: this.config.enableSmartCommitAnalysis
        }
      };

    } catch (error) {
      this.logger.error('Failed to initialize Intelligent Git Coordination:', error);
      throw error;
    }
  }

  /**
   * Setup intelligent git hooks
   */
  async setupIntelligentGitHooks() {
    const hooks = {
      'pre-commit': this.generatePreCommitHook(),
      'post-commit': this.generatePostCommitHook(),
      'pre-push': this.generatePrePushHook()
    };

    const hooksDir = '.git/hooks';

    for (const [hookName, hookContent] of Object.entries(hooks)) {
      const hookPath = path.join(hooksDir, hookName);

      try {
        await fs.writeFile(hookPath, hookContent);
        await fs.chmod(hookPath, 0o755);
        this.logger.debug(`Created intelligent git hook: ${hookName}`);
      } catch (error) {
        this.logger.warn(`Failed to create git hook ${hookName}:`, error.message);
      }
    }
  }

  /**
   * Perform intelligent commit with AI analysis
   */
  async performIntelligentCommit(options = {}) {
    const {
      message,
      files = [],
      skipAnalysis = false,
      priority = 'normal',
      collaborationContext = null
    } = options;

    this.logger.info('Performing intelligent commit', { priority, files: files.length });

    try {
      // 1. Analyze changes for commit worthiness
      if (!skipAnalysis) {
        const analysis = await this.analyzeChangesForCommit(files);

        if (!analysis.shouldCommit) {
          this.logger.info('Changes do not meet commit criteria', analysis.reason);
          return { success: false, reason: analysis.reason };
        }
      }

      // 2. Generate intelligent commit message if not provided
      const commitMessage = message || await this.generateIntelligentCommitMessage(files);

      // 3. Pre-commit validation
      const validation = await this.validatePreCommit(files);
      if (!validation.valid) {
        // Attempt auto-fixes
        const fixes = await this.generatePreCommitFixes(validation.issues);
        if (fixes.length > 0) {
          await this.applyPreCommitFixes(fixes);
        } else {
          return { success: false, reason: 'Pre-commit validation failed', issues: validation.issues };
        }
      }

      // 4. Stage files intelligently
      await this.stageFilesIntelligently(files);

      // 5. Perform commit
      const commitResult = await this.executeCommit(commitMessage);

      // 6. Post-commit analysis and actions
      await this.performPostCommitAnalysis(commitResult);

      // 7. Intelligent push decision
      const pushDecision = await this.decidePushStrategy(commitResult, priority);
      if (pushDecision.shouldPush) {
        await this.performIntelligentPush(pushDecision);
      }

      this.logger.info('Intelligent commit completed successfully', {
        commitHash: commitResult.hash,
        pushedToRemote: pushDecision.shouldPush
      });

      return {
        success: true,
        commitHash: commitResult.hash,
        commitMessage,
        pushedToRemote: pushDecision.shouldPush,
        analysis: {
          filesChanged: files.length,
          codeQualityImpact: validation.qualityImpact,
          collaborationImpact: collaborationContext ? 'high' : 'low'
        }
      };

    } catch (error) {
      this.logger.error('Intelligent commit failed:', error);
      throw error;
    }
  }

  /**
   * Intelligent conflict resolution with AI assistance
   */
  async resolveConflictsIntelligently(conflictFiles) {
    this.logger.info('Starting intelligent conflict resolution', { conflicts: conflictFiles.length });

    const resolutionResults = [];

    for (const conflictFile of conflictFiles) {
      try {
        // 1. Analyze conflict complexity
        const conflictAnalysis = await this.analyzeConflictComplexity(conflictFile);

        // 2. Generate resolution strategies
        const strategies = await this.generateResolutionStrategies(conflictAnalysis);

        // 3. Apply best strategy with confidence scoring
        const bestStrategy = strategies.find(s => s.confidence > this.config.autoMergeThreshold);

        if (bestStrategy) {
          const resolution = await this.applyResolutionStrategy(conflictFile, bestStrategy);
          resolutionResults.push({
            file: conflictFile,
            resolved: true,
            strategy: bestStrategy.name,
            confidence: bestStrategy.confidence,
            ...resolution
          });
        } else {
          // Mark for manual resolution
          resolutionResults.push({
            file: conflictFile,
            resolved: false,
            reason: 'Insufficient confidence for auto-resolution',
            strategies: strategies.map(s => ({ name: s.name, confidence: s.confidence }))
          });
        }

      } catch (error) {
        this.logger.error(`Conflict resolution failed for ${conflictFile}:`, error);
        resolutionResults.push({
          file: conflictFile,
          resolved: false,
          error: error.message
        });
      }
    }

    // Generate resolution report
    const report = this.generateConflictResolutionReport(resolutionResults);
    await this.saveConflictResolutionReport(report);

    return resolutionResults;
  }

  /**
   * Intelligent branch management
   */
  async createIntelligentBranch(branchType, context = {}) {
    const {
      baseBranch = 'main',
      description = '',
      priority = 'normal',
      collaborationMode = false
    } = context;

    // Generate intelligent branch name
    const branchName = await this.generateIntelligentBranchName(branchType, context);

    try {
      // Create branch with intelligent base selection
      const optimalBase = await this.selectOptimalBaseBranch(baseBranch, branchType);

      execSync(`git checkout -b ${branchName} ${optimalBase}`, { stdio: 'pipe' });

      // Setup branch metadata
      const branchMetadata = {
        name: branchName,
        type: branchType,
        creator: `claude-${this.config.claudeInstanceRole}`,
        created: new Date().toISOString(),
        description,
        priority,
        collaborationMode,
        baseBranch: optimalBase,
        anticipatedMergeComplexity: await this.estimateMergeComplexity(optimalBase)
      };

      await this.saveBranchMetadata(branchName, branchMetadata);

      this.logger.info('Intelligent branch created', {
        branchName,
        type: branchType,
        baseBranch: optimalBase
      });

      return {
        success: true,
        branchName,
        metadata: branchMetadata
      };

    } catch (error) {
      this.logger.error('Intelligent branch creation failed:', error);
      throw error;
    }
  }

  /**
   * Smart merge with AI-driven strategy selection
   */
  async performSmartMerge(sourceBranch, targetBranch = 'main', options = {}) {
    const {
      strategy = 'auto',
      requireReview = false,
      preserveHistory = true
    } = options;

    this.logger.info('Performing smart merge', { sourceBranch, targetBranch, strategy });

    try {
      // 1. Pre-merge analysis
      const mergeAnalysis = await this.analyzeMergeComplexity(sourceBranch, targetBranch);

      // 2. Select optimal merge strategy
      const mergeStrategy = await this.selectOptimalMergeStrategy(mergeAnalysis, options);

      // 3. Pre-merge validation
      const validation = await this.validatePreMerge(sourceBranch, targetBranch);
      if (!validation.valid) {
        return { success: false, reason: 'Pre-merge validation failed', issues: validation.issues };
      }

      // 4. Execute merge with selected strategy
      const mergeResult = await this.executeMergeStrategy(sourceBranch, targetBranch, mergeStrategy);

      // 5. Post-merge validation and cleanup
      await this.performPostMergeValidation(mergeResult);

      return {
        success: true,
        strategy: mergeStrategy.name,
        conflicts: mergeResult.conflicts,
        commitHash: mergeResult.commitHash,
        analysis: mergeAnalysis
      };

    } catch (error) {
      this.logger.error('Smart merge failed:', error);
      throw error;
    }
  }

  /**
   * Generate intelligent commit message using AI
   */
  async generateIntelligentCommitMessage(files) {
    try {
      // Analyze changed files
      const changeAnalysis = await this.analyzeFileChanges(files);

      // Use LLM to generate contextual commit message
      const prompt = this.buildCommitMessagePrompt(changeAnalysis);

      const llmResponse = await this.orchestrator.processRequest({
        action: 'llm/invoke',
        body: {
          systemPrompt: 'You are an expert at writing clear, conventional commit messages. Follow the format: type(scope): description',
          userPrompt: prompt,
          temperature: 0.3,
          maxTokens: 200
        }
      });

      let commitMessage = llmResponse.data?.content || 'chore: Update files';

      // Add Claude Code signature
      commitMessage += '\n\n🤖 Generated with [Claude Code](https://claude.ai/code)';
      commitMessage += '\n\nCo-Authored-By: Claude <noreply@anthropic.com>';

      return commitMessage;

    } catch (error) {
      this.logger.warn('LLM commit message generation failed, using fallback:', error.message);
      return 'chore: Update files\n\n🤖 Generated with [Claude Code](https://claude.ai/code)\n\nCo-Authored-By: Claude <noreply@anthropic.com>';
    }
  }

  /**
   * Build prompt for commit message generation
   */
  buildCommitMessagePrompt(changeAnalysis) {
    return `Analyze these code changes and generate a conventional commit message:

Files changed: ${changeAnalysis.files.join(', ')}
Total changes: ${changeAnalysis.totalChanges} lines
Change types: ${changeAnalysis.changeTypes.join(', ')}
Impact level: ${changeAnalysis.impactLevel}

Context:
${changeAnalysis.context}

Generate a commit message following the pattern: type(scope): description
Types: feat, fix, docs, style, refactor, perf, test, chore
Keep the description under 50 characters.`;
  }

  /**
   * Analyze file changes for commit message generation
   */
  async analyzeFileChanges(files) {
    const analysis = {
      files: files,
      totalChanges: 0,
      changeTypes: [],
      impactLevel: 'low',
      context: ''
    };

    try {
      // Get diff stats
      const diffOutput = execSync('git diff --stat --cached', { encoding: 'utf8' });
      analysis.totalChanges = this.parseDiffStats(diffOutput);

      // Determine change types based on file patterns
      analysis.changeTypes = this.determineChangeTypes(files);

      // Assess impact level
      analysis.impactLevel = this.assessImpactLevel(files, analysis.totalChanges);

      // Build context
      analysis.context = this.buildChangeContext(files, analysis.changeTypes);

    } catch (error) {
      this.logger.warn('File change analysis failed:', error.message);
    }

    return analysis;
  }

  // Helper methods
  generatePreCommitHook() {
    return `#!/bin/sh
# Intelligent pre-commit hook
echo "🤖 Running intelligent pre-commit analysis..."
# Add intelligent checks here
exit 0`;
  }

  generatePostCommitHook() {
    return `#!/bin/sh
# Intelligent post-commit hook
echo "✅ Commit completed - running post-commit analysis..."
# Add post-commit analysis here
exit 0`;
  }

  generatePrePushHook() {
    return `#!/bin/sh
# Intelligent pre-push hook
echo "🚀 Running intelligent pre-push validation..."
# Add pre-push validation here
exit 0`;
  }

  // Placeholder implementations for complex methods
  async configureBranchManagement() { /* Implementation needed */ }
  async initializeConflictResolutionAI() { /* Implementation needed */ }
  async setupCommitAnalysis() { /* Implementation needed */ }
  async analyzeChangesForCommit(files) { return { shouldCommit: true, reason: 'Valid changes detected' }; }
  async validatePreCommit(files) { return { valid: true, qualityImpact: 'positive' }; }
  async generatePreCommitFixes(issues) { return []; }
  async applyPreCommitFixes(fixes) { /* Implementation needed */ }
  async stageFilesIntelligently(files) {
    if (files.length > 0) {
      execSync(`git add ${files.join(' ')}`, { stdio: 'pipe' });
    } else {
      execSync('git add .', { stdio: 'pipe' });
    }
  }
  async executeCommit(message) {
    const output = execSync(`git commit -m "${message.replace(/"/g, '\\"')}"`, { encoding: 'utf8' });
    const hash = execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim();
    return { hash, output };
  }
  async performPostCommitAnalysis(commitResult) { /* Implementation needed */ }
  async decidePushStrategy(commitResult, priority) {
    return { shouldPush: priority === 'high' || priority === 'critical', strategy: 'simple' };
  }
  async performIntelligentPush(pushDecision) {
    execSync('git push origin HEAD', { stdio: 'pipe' });
  }

  parseDiffStats(diffOutput) {
    const match = diffOutput.match(/(\d+) insertions?.*?(\d+) deletions?/);
    return match ? parseInt(match[1]) + parseInt(match[2]) : 0;
  }

  determineChangeTypes(files) {
    const types = [];
    if (files.some(f => f.includes('test') || f.includes('spec'))) types.push('test');
    if (files.some(f => f.includes('.md') || f.includes('README'))) types.push('docs');
    if (files.some(f => f.includes('src/'))) types.push('code');
    if (files.some(f => f.includes('config') || f.includes('.json'))) types.push('config');
    return types.length > 0 ? types : ['misc'];
  }

  assessImpactLevel(files, totalChanges) {
    if (totalChanges > 500) return 'high';
    if (totalChanges > 100) return 'medium';
    return 'low';
  }

  buildChangeContext(files, changeTypes) {
    return `Modified ${files.length} files with ${changeTypes.join(', ')} changes`;
  }
}

export default IntelligentGitCoordination;