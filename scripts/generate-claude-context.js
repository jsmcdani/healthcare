#!/usr/bin/env node

/**
 * Generate Claude Context Summary
 * Extracts and summarizes current work context for inter-Claude collaboration
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';

class ClaudeContextGenerator {
  constructor() {
    this.contextDir = '.claude-context';
    this.ensureDirectoryExists();
  }

  ensureDirectoryExists() {
    if (!fs.existsSync(this.contextDir)) {
      fs.mkdirSync(this.contextDir, { recursive: true });
    }
    if (!fs.existsSync(path.join(this.contextDir, 'latest-tests'))) {
      fs.mkdirSync(path.join(this.contextDir, 'latest-tests'), { recursive: true });
    }
  }

  getRecentCommits() {
    try {
      const commits = execSync('git log --oneline -10', { encoding: 'utf8' });
      return commits.trim().split('\n');
    } catch (error) {
      console.error('Error getting commits:', error);
      return [];
    }
  }

  getModifiedFiles() {
    try {
      const files = execSync('git diff --name-only HEAD~5', { encoding: 'utf8' });
      return files.trim().split('\n').filter(f => f);
    } catch (error) {
      console.error('Error getting modified files:', error);
      return [];
    }
  }

  analyzeTestResults() {
    const testResultsDir = 'test-results';
    const summary = {
      totalTests: 0,
      passed: 0,
      failed: 0,
      successRate: 0,
      latestTests: []
    };

    if (!fs.existsSync(testResultsDir)) {
      return summary;
    }

    // Find recent test files
    const findCommand = process.platform === 'win32'
      ? `powershell -Command "Get-ChildItem -Path ${testResultsDir} -Filter *.json -Recurse | Where-Object { $_.LastWriteTime -gt (Get-Date).AddDays(-1) } | Select-Object -ExpandProperty FullName"`
      : `find ${testResultsDir} -name "*.json" -mtime -1`;

    try {
      const testFiles = execSync(findCommand, { encoding: 'utf8' })
        .trim()
        .split('\n')
        .filter(f => f);

      testFiles.forEach(file => {
        try {
          const content = JSON.parse(fs.readFileSync(file, 'utf8'));
          if (content.success !== undefined) {
            summary.totalTests++;
            if (content.success) summary.passed++;
            else summary.failed++;

            summary.latestTests.push({
              file: path.basename(file),
              success: content.success,
              timestamp: content.timestamp || new Date().toISOString()
            });
          }
        } catch (e) {
          // Skip invalid JSON files
        }
      });

      summary.successRate = summary.totalTests > 0
        ? Math.round((summary.passed / summary.totalTests) * 100)
        : 0;

    } catch (error) {
      console.error('Error analyzing test results:', error);
    }

    return summary;
  }

  extractCurrentWork() {
    const todoFile = 'TODO.md';
    const claudeFile = 'CLAUDE.md';

    const work = {
      activeTasks: [],
      completedTasks: [],
      blockers: []
    };

    // Check for TODO file
    if (fs.existsSync(todoFile)) {
      const content = fs.readFileSync(todoFile, 'utf8');
      const lines = content.split('\n');

      lines.forEach(line => {
        if (line.includes('- [ ]')) {
          work.activeTasks.push(line.replace('- [ ]', '').trim());
        } else if (line.includes('- [x]')) {
          work.completedTasks.push(line.replace('- [x]', '').trim());
        } else if (line.includes('BLOCKED:') || line.includes('⚠️')) {
          work.blockers.push(line.trim());
        }
      });
    }

    return work;
  }

  determineNextActions() {
    const actions = [];
    const testResults = this.analyzeTestResults();
    const modifiedFiles = this.getModifiedFiles();
    const claudeRole = this.detectClaudeRole();

    // Check production health status
    const prodHealthPath = path.join(this.contextDir, 'prod-health.json');
    let prodHealth = null;
    if (fs.existsSync(prodHealthPath)) {
      try {
        prodHealth = JSON.parse(fs.readFileSync(prodHealthPath, 'utf8'));
      } catch (e) {
        // Ignore parsing errors
      }
    }

    // Check security validation
    const securityPath = path.join(this.contextDir, 'security-validation.json');
    let securityStatus = null;
    if (fs.existsSync(securityPath)) {
      try {
        securityStatus = JSON.parse(fs.readFileSync(securityPath, 'utf8'));
      } catch (e) {
        // Ignore parsing errors
      }
    }

    // Role-specific action recommendations
    if (claudeRole === 'production') {
      // Production Claude actions
      if (prodHealth?.status === 'unreachable') {
        actions.push('🔴 URGENT: Investigate production health issues - containers may be down');
      }

      if (securityStatus?.approvalRequired) {
        actions.push('⚠️ Review high-impact changes before deployment');
      }

      if (testResults.successRate < 95) {
        actions.push('🔍 Validate DEV test results in production environment');
      }

      actions.push('Monitor production container health and performance');
      actions.push('Validate DEV changes against production APIs');

    } else if (claudeRole === 'development') {
      // Development Claude actions
      if (testResults.successRate < 95) {
        actions.push(`🔧 Fix failing tests (current success rate: ${testResults.successRate}%)`);
      }

      if (modifiedFiles.some(f => f.includes('prompt'))) {
        actions.push('🧪 Test updated prompts with real workflows');
      }

      if (modifiedFiles.some(f => f.includes('service'))) {
        actions.push('🔍 Run integration tests for modified services');
      }

      actions.push('Continue feature development and testing');
      actions.push('Prepare deployment packages for PROD validation');
    }

    // Common actions based on file changes
    if (modifiedFiles.some(f => f.includes('.md'))) {
      actions.push('📝 Review and update documentation');
    }

    // Security-based actions
    if (securityStatus?.securityIssues?.length > 0) {
      actions.push('🔒 Address security issues before proceeding');
    }

    // Check for uncommitted changes
    try {
      const status = execSync('git status --porcelain', { encoding: 'utf8' });
      if (status.trim()) {
        actions.push('💾 Commit pending changes');
      }
    } catch (e) {
      // Ignore git errors
    }

    // Default actions if none identified
    if (actions.length === 0) {
      actions.push('Continue with planned development tasks');
      actions.push('Run comprehensive test suite');
    }

    return actions;
  }

  detectClaudeRole() {
    // Try to detect Claude role from environment or context
    if (process.env.CLAUDE_INSTANCE_ROLE) {
      return process.env.CLAUDE_INSTANCE_ROLE;
    }

    // Check for production indicators
    const commits = this.getRecentCommits();
    const recentWork = commits.join(' ').toLowerCase();

    if (recentWork.includes('prod:') || recentWork.includes('production')) {
      return 'production';
    } else if (recentWork.includes('dev:') || recentWork.includes('development')) {
      return 'development';
    }

    // Default to development
    return 'development';
  }

  generateProductionMetrics() {
    const metrics = {
      timestamp: new Date().toISOString(),
      role: this.detectClaudeRole(),
      environment: process.env.NODE_ENV || 'development'
    };

    // Add production-specific metrics if available
    if (metrics.role === 'production') {
      try {
        // Check for production health data
        const prodHealthPath = path.join(this.contextDir, 'prod-health.json');
        if (fs.existsSync(prodHealthPath)) {
          metrics.productionHealth = JSON.parse(fs.readFileSync(prodHealthPath, 'utf8'));
        }

        // Add container status if available
        metrics.containers = {
          status: 'checking',
          lastHealthCheck: new Date().toISOString()
        };
      } catch (e) {
        metrics.productionHealth = { error: e.message };
      }
    }

    return metrics;
  }

  generateSummary() {
    const commits = this.getRecentCommits();
    const modifiedFiles = this.getModifiedFiles();
    const testResults = this.analyzeTestResults();
    const currentWork = this.extractCurrentWork();
    const nextActions = this.determineNextActions();
    const productionMetrics = this.generateProductionMetrics();

    const summary = {
      timestamp: new Date().toISOString(),
      claudeRole: productionMetrics.role,
      recentWork: {
        commits: commits.slice(0, 5),
        modifiedFiles: modifiedFiles.slice(0, 10),
        activeTasks: currentWork.activeTasks,
        completedTasks: currentWork.completedTasks.slice(0, 5)
      },
      testStatus: {
        summary: `${testResults.passed}/${testResults.totalTests} tests passing (${testResults.successRate}%)`,
        successRate: testResults.successRate,
        latestTests: testResults.latestTests.slice(0, 5)
      },
      nextActions: nextActions,
      environment: {
        branch: this.getCurrentBranch(),
        nodeVersion: process.version,
        platform: process.platform,
        timestamp: new Date().toISOString()
      },
      blockers: currentWork.blockers,
      productionMetrics: productionMetrics,
      collaborationStatus: {
        lastSync: new Date().toISOString(),
        role: productionMetrics.role,
        readyForHandoff: nextActions.length > 0,
        urgentActions: nextActions.filter(action => action.includes('🔴') || action.includes('URGENT')),
        approvalRequired: this.checkApprovalRequired()
      }
    };

    return summary;
  }

  getCurrentBranch() {
    try {
      return execSync('git branch --show-current', { encoding: 'utf8' }).trim();
    } catch (error) {
      return 'unknown';
    }
  }

  checkApprovalRequired() {
    const securityPath = path.join(this.contextDir, 'security-validation.json');
    if (fs.existsSync(securityPath)) {
      try {
        const securityStatus = JSON.parse(fs.readFileSync(securityPath, 'utf8'));
        return securityStatus.approvalRequired || false;
      } catch (e) {
        return false;
      }
    }
    return false;
  }

  saveContext() {
    const summary = this.generateSummary();

    // Save full summary
    fs.writeFileSync(
      path.join(this.contextDir, 'summary.json'),
      JSON.stringify(summary, null, 2)
    );

    // Save individual components for easy access
    fs.writeFileSync(
      path.join(this.contextDir, 'recent-work.json'),
      JSON.stringify(summary.recentWork, null, 2)
    );

    fs.writeFileSync(
      path.join(this.contextDir, 'test-status.json'),
      JSON.stringify(summary.testStatus, null, 2)
    );

    fs.writeFileSync(
      path.join(this.contextDir, 'next-actions.json'),
      JSON.stringify(summary.nextActions, null, 2)
    );

    // Save Claude-specific status for coordination
    fs.writeFileSync(
      path.join(this.contextDir, 'claude-status.json'),
      JSON.stringify(summary.collaborationStatus, null, 2)
    );

    // Generate markdown summary
    const markdown = `# Claude Context Summary

Generated: ${summary.timestamp}

## Recent Work
### Commits
${summary.recentWork.commits.map(c => `- ${c}`).join('\n')}

### Modified Files
${summary.recentWork.modifiedFiles.map(f => `- ${f}`).join('\n')}

## Test Status
**${summary.testStatus.summary}**

### Latest Test Results
${summary.testStatus.latestTests.map(t =>
  `- ${t.file}: ${t.success ? '✅ PASSED' : '❌ FAILED'}`
).join('\n')}

## Active Tasks
${summary.recentWork.activeTasks.map(t => `- [ ] ${t}`).join('\n')}

## Next Actions
${summary.nextActions.map(a => `- ${a}`).join('\n')}

${summary.blockers.length > 0 ? `## ⚠️ Blockers\n${summary.blockers.map(b => `- ${b}`).join('\n')}` : ''}
`;

    fs.writeFileSync(
      path.join(this.contextDir, 'CONTEXT.md'),
      markdown
    );

    console.log('✅ Claude context generated successfully');
    console.log(`📊 Test Success Rate: ${summary.testStatus.successRate}%`);
    console.log(`📝 Next Actions: ${summary.nextActions.length} identified`);

    return summary;
  }
}

// Execute if run directly
if (import.meta.url === `file://${process.argv[1]}`) {
  const generator = new ClaudeContextGenerator();
  generator.saveContext();
}