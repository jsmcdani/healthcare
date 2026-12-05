#!/usr/bin/env node

/**
 * Claude Code Collaboration Framework
 * Manages dual Claude development with shared GitHub repository synchronization
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export class ClaudeCollaborationFramework {
  constructor() {
    this.config = {
      sharedRepo: 'https://github.com/jsmcdani/servient-platform-shared',
      localClaudeRole: 'development', // development | production
      partnerClaudeRole: 'production', // production | development

      // Context archiving settings
      sessionArchiving: {
        enabled: true,
        archiveAfterMinutes: 30,
        maxContextSize: 50000, // characters
        archiveLocation: './claude-context-archive/'
      },

      // Commit automation settings
      autoCommit: {
        enabled: true,
        commitAfterChanges: 5, // files
        periodicCommitMinutes: 15,
        sessionEndCommit: true
      },

      // Synchronization settings
      sync: {
        pullBeforeWork: true,
        pushAfterCommit: true,
        conflictResolution: 'merge', // merge | overwrite | manual
        syncIntervalMinutes: 10
      }
    };

    this.sessionContext = {
      sessionId: this.generateSessionId(),
      startTime: new Date().toISOString(),
      lastCommit: null,
      changesSinceCommit: 0,
      contextSize: 0,
      workItems: []
    };

    this.collaborationState = {
      partnerActive: false,
      lastPartnerSync: null,
      sharedContext: {},
      lockFiles: new Set()
    };
  }

  /**
   * Initialize collaboration framework
   */
  async initialize() {
    console.log('🤝 Initializing Claude Collaboration Framework');
    console.log(`Role: ${this.config.localClaudeRole.toUpperCase()} Claude`);
    console.log(`Session ID: ${this.sessionContext.sessionId}`);

    try {
      // Setup directory structure
      await this.setupDirectoryStructure();

      // Initialize git configuration
      await this.initializeGitConfiguration();

      // Load existing session context
      await this.loadExistingContext();

      // Start monitoring systems
      this.startPeriodicTasks();

      // Sync with partner Claude
      await this.initialSync();

      console.log('✅ Collaboration framework initialized successfully');

    } catch (error) {
      console.error('❌ Failed to initialize collaboration framework:', error);
      throw error;
    }
  }

  /**
   * Setup directory structure for collaboration
   */
  async setupDirectoryStructure() {
    const dirs = [
      this.config.sessionArchiving.archiveLocation,
      './claude-context-archive/sessions/',
      './claude-context-archive/commits/',
      './claude-context-archive/sync-logs/',
      './shared-context/',
      './partner-sync/'
    ];

    dirs.forEach(dir => {
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
        console.log(`📁 Created directory: ${dir}`);
      }
    });
  }

  /**
   * Initialize git configuration for collaboration
   */
  async initializeGitConfiguration() {
    console.log('🔧 Setting up git configuration for collaboration...');

    // Set git user for automated commits
    const gitCommands = [
      'git config user.name "Claude Code Development"',
      'git config user.email "claude-dev@servient.platform"',
      'git config push.default simple',
      'git config pull.rebase false'
    ];

    for (const command of gitCommands) {
      try {
        const { execSync } = await import('child_process');
        execSync(command, { stdio: 'pipe' });
      } catch (error) {
        console.warn(`⚠️ Git config warning: ${command} failed`);
      }
    }
  }

  /**
   * Load existing session context
   */
  async loadExistingContext() {
    try {
      const contextFile = path.join(this.config.sessionArchiving.archiveLocation, 'current-session.json');

      if (fs.existsSync(contextFile)) {
        const existingContext = JSON.parse(fs.readFileSync(contextFile, 'utf8'));

        // Check if session should continue or start new
        const sessionAge = Date.now() - new Date(existingContext.startTime).getTime();
        const maxAge = this.config.sessionArchiving.archiveAfterMinutes * 60 * 1000;

        if (sessionAge < maxAge) {
          this.sessionContext = { ...this.sessionContext, ...existingContext };
          console.log(`📋 Resumed session: ${this.sessionContext.sessionId}`);
        } else {
          await this.archiveOldSession(existingContext);
          console.log(`🔄 Started new session (previous session archived)`);
        }
      }
    } catch (error) {
      console.warn('⚠️ Could not load existing context:', error.message);
    }
  }

  /**
   * Perform initial synchronization with partner Claude
   */
  async initialSync() {
    console.log('🔄 Performing initial sync with partner Claude...');

    try {
      // Pull latest changes from shared repository
      if (this.config.sync.pullBeforeWork) {
        await this.pullFromSharedRepo();
      }

      // Check for partner activity
      await this.checkPartnerActivity();

      // Load shared context
      await this.loadSharedContext();

      console.log('✅ Initial sync completed');

    } catch (error) {
      console.warn('⚠️ Initial sync failed:', error.message);
    }
  }

  /**
   * Start periodic monitoring and automation tasks
   */
  startPeriodicTasks() {
    console.log('⏰ Starting periodic automation tasks...');

    // Periodic commit check
    if (this.config.autoCommit.enabled) {
      setInterval(() => {
        this.checkPeriodicCommit();
      }, this.config.autoCommit.periodicCommitMinutes * 60 * 1000);
    }

    // Synchronization check
    setInterval(() => {
      this.performPeriodicSync();
    }, this.config.sync.syncIntervalMinutes * 60 * 1000);

    // Context size monitoring
    setInterval(() => {
      this.checkContextSize();
    }, 5 * 60 * 1000); // Every 5 minutes
  }

  /**
   * Record work item for session tracking
   */
  recordWorkItem(description, files = [], type = 'development') {
    const workItem = {
      id: this.generateWorkId(),
      timestamp: new Date().toISOString(),
      description: description,
      files: files,
      type: type,
      sessionId: this.sessionContext.sessionId
    };

    this.sessionContext.workItems.push(workItem);
    this.sessionContext.changesSinceCommit += files.length;

    console.log(`📝 Recorded work item: ${description}`);

    // Check if auto-commit threshold reached
    if (this.config.autoCommit.enabled &&
        this.sessionContext.changesSinceCommit >= this.config.autoCommit.commitAfterChanges) {
      this.triggerAutoCommit('file_change_threshold');
    }

    return workItem;
  }

  /**
   * Trigger automatic commit
   */
  async triggerAutoCommit(reason = 'periodic') {
    console.log(`🔄 Triggering auto-commit (reason: ${reason})...`);

    try {
      const commitMessage = this.generateCommitMessage(reason);
      await this.performCommit(commitMessage);

      // Archive session context
      await this.archiveCurrentSession();

      // Sync with partner
      if (this.config.sync.pushAfterCommit) {
        await this.pushToSharedRepo();
      }

      console.log('✅ Auto-commit completed successfully');

    } catch (error) {
      console.error('❌ Auto-commit failed:', error);
    }
  }

  /**
   * Generate commit message based on session context
   */
  generateCommitMessage(reason) {
    const workSummary = this.sessionContext.workItems
      .slice(-5) // Last 5 work items
      .map(item => item.description)
      .join('; ');

    const timestamp = new Date().toISOString();

    return `${reason}: ${workSummary}

Session: ${this.sessionContext.sessionId}
Work items: ${this.sessionContext.workItems.length}
Files changed: ${this.sessionContext.changesSinceCommit}
Timestamp: ${timestamp}

🤖 Generated with [Claude Code](https://claude.ai/code)

Co-Authored-By: Claude <noreply@anthropic.com>`;
  }

  /**
   * Perform git commit
   */
  async performCommit(message) {
    const { execSync } = await import('child_process');

    try {
      // Add all changes
      execSync('git add .', { stdio: 'pipe' });

      // Check if there are changes to commit
      const status = execSync('git status --porcelain', { encoding: 'utf8' });

      if (status.trim() === '') {
        console.log('ℹ️ No changes to commit');
        return;
      }

      // Commit with generated message
      execSync(`git commit -m "${message.replace(/"/g, '\\"')}"`, { stdio: 'pipe' });

      this.sessionContext.lastCommit = new Date().toISOString();
      this.sessionContext.changesSinceCommit = 0;

      console.log('✅ Git commit successful');

    } catch (error) {
      console.error('❌ Git commit failed:', error.message);
      throw error;
    }
  }

  /**
   * Pull from shared repository
   */
  async pullFromSharedRepo() {
    console.log('⬇️ Pulling from shared repository...');

    const { execSync } = await import('child_process');

    try {
      // Fetch latest changes
      execSync('git fetch origin', { stdio: 'pipe' });

      // Pull with merge strategy
      if (this.config.sync.conflictResolution === 'merge') {
        execSync('git pull origin main --no-rebase', { stdio: 'pipe' });
      } else {
        execSync('git pull origin main --rebase', { stdio: 'pipe' });
      }

      console.log('✅ Pull completed successfully');

    } catch (error) {
      console.error('❌ Pull failed:', error.message);
      // Don't throw - continue with local work
    }
  }

  /**
   * Push to shared repository
   */
  async pushToSharedRepo() {
    console.log('⬆️ Pushing to shared repository...');

    const { execSync } = await import('child_process');

    try {
      execSync('git push origin main', { stdio: 'pipe' });
      console.log('✅ Push completed successfully');

    } catch (error) {
      console.error('❌ Push failed:', error.message);
      // Store for retry later
      this.collaborationState.pendingPush = true;
    }
  }

  /**
   * Check for partner Claude activity
   */
  async checkPartnerActivity() {
    try {
      // Check for partner-specific files or commits
      const { execSync } = await import('child_process');

      const recentCommits = execSync('git log --oneline -10', { encoding: 'utf8' });
      const partnerCommits = recentCommits.split('\n').filter(commit =>
        commit.includes('Claude Code Production') || commit.includes('Partner Claude')
      );

      this.collaborationState.partnerActive = partnerCommits.length > 0;
      this.collaborationState.lastPartnerSync = new Date().toISOString();

      if (this.collaborationState.partnerActive) {
        console.log('👥 Partner Claude activity detected');
      }

    } catch (error) {
      console.warn('⚠️ Could not check partner activity:', error.message);
    }
  }

  /**
   * Load shared context from repository
   */
  async loadSharedContext() {
    try {
      const sharedContextFile = './shared-context/claude-shared-context.json';

      if (fs.existsSync(sharedContextFile)) {
        const sharedContext = JSON.parse(fs.readFileSync(sharedContextFile, 'utf8'));
        this.collaborationState.sharedContext = sharedContext;

        console.log('📋 Loaded shared context from partner Claude');
      }

    } catch (error) {
      console.warn('⚠️ Could not load shared context:', error.message);
    }
  }

  /**
   * Update shared context for partner Claude
   */
  async updateSharedContext(contextUpdate) {
    try {
      const sharedContextFile = './shared-context/claude-shared-context.json';

      const currentContext = this.collaborationState.sharedContext;
      const updatedContext = {
        ...currentContext,
        ...contextUpdate,
        lastUpdated: new Date().toISOString(),
        updatedBy: this.config.localClaudeRole,
        sessionId: this.sessionContext.sessionId
      };

      fs.writeFileSync(sharedContextFile, JSON.stringify(updatedContext, null, 2));
      this.collaborationState.sharedContext = updatedContext;

      console.log('📤 Updated shared context for partner Claude');

    } catch (error) {
      console.error('❌ Failed to update shared context:', error);
    }
  }

  /**
   * Archive current session
   */
  async archiveCurrentSession() {
    try {
      const archiveFile = path.join(
        this.config.sessionArchiving.archiveLocation,
        'sessions',
        `session-${this.sessionContext.sessionId}.json`
      );

      const sessionData = {
        ...this.sessionContext,
        endTime: new Date().toISOString(),
        archivedAt: new Date().toISOString()
      };

      fs.writeFileSync(archiveFile, JSON.stringify(sessionData, null, 2));
      console.log(`📦 Session archived: ${archiveFile}`);

    } catch (error) {
      console.error('❌ Failed to archive session:', error);
    }
  }

  /**
   * Archive old session and start new
   */
  async archiveOldSession(oldSession) {
    await this.archiveCurrentSession();

    // Reset session context
    this.sessionContext = {
      sessionId: this.generateSessionId(),
      startTime: new Date().toISOString(),
      lastCommit: null,
      changesSinceCommit: 0,
      contextSize: 0,
      workItems: []
    };
  }

  /**
   * Check if periodic commit is needed
   */
  async checkPeriodicCommit() {
    if (!this.sessionContext.lastCommit) {
      return; // No previous commit to compare
    }

    const lastCommitTime = new Date(this.sessionContext.lastCommit).getTime();
    const now = Date.now();
    const timeSinceCommit = now - lastCommitTime;
    const periodicThreshold = this.config.autoCommit.periodicCommitMinutes * 60 * 1000;

    if (timeSinceCommit >= periodicThreshold && this.sessionContext.changesSinceCommit > 0) {
      await this.triggerAutoCommit('periodic_commit');
    }
  }

  /**
   * Perform periodic synchronization
   */
  async performPeriodicSync() {
    console.log('🔄 Performing periodic sync...');

    try {
      await this.pullFromSharedRepo();
      await this.checkPartnerActivity();
      await this.loadSharedContext();

      // Push pending changes if any
      if (this.collaborationState.pendingPush) {
        await this.pushToSharedRepo();
        this.collaborationState.pendingPush = false;
      }

    } catch (error) {
      console.warn('⚠️ Periodic sync failed:', error.message);
    }
  }

  /**
   * Check context size and archive if needed
   */
  checkContextSize() {
    const currentSize = JSON.stringify(this.sessionContext).length;
    this.sessionContext.contextSize = currentSize;

    if (currentSize >= this.config.sessionArchiving.maxContextSize) {
      console.log('📦 Context size limit reached - triggering archive...');
      this.triggerAutoCommit('context_size_limit');
    }
  }

  /**
   * End session with final commit and archive
   */
  async endSession() {
    console.log('🔚 Ending Claude Code session...');

    try {
      // Final commit if enabled
      if (this.config.autoCommit.sessionEndCommit && this.sessionContext.changesSinceCommit > 0) {
        await this.triggerAutoCommit('session_end');
      }

      // Update shared context with session end
      await this.updateSharedContext({
        sessionEnded: true,
        endedAt: new Date().toISOString(),
        finalWorkItemCount: this.sessionContext.workItems.length
      });

      // Final archive
      await this.archiveCurrentSession();

      console.log('✅ Session ended successfully');

    } catch (error) {
      console.error('❌ Session end failed:', error);
    }
  }

  /**
   * Generate unique session ID
   */
  generateSessionId() {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 8);
    return `claude-${this.config.localClaudeRole}-${timestamp}-${random}`;
  }

  /**
   * Generate unique work ID
   */
  generateWorkId() {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 6);
    return `work-${timestamp}-${random}`;
  }

  /**
   * Get collaboration status
   */
  getCollaborationStatus() {
    return {
      session: this.sessionContext,
      collaboration: this.collaborationState,
      config: this.config
    };
  }
}

// Auto-initialize if imported
let collaborationFramework = null;

export function getCollaborationFramework() {
  if (!collaborationFramework) {
    collaborationFramework = new ClaudeCollaborationFramework();
  }
  return collaborationFramework;
}

// Hook into process exit for session cleanup
process.on('SIGINT', async () => {
  if (collaborationFramework) {
    await collaborationFramework.endSession();
  }
  process.exit(0);
});

process.on('SIGTERM', async () => {
  if (collaborationFramework) {
    await collaborationFramework.endSession();
  }
  process.exit(0);
});