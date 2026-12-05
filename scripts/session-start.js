#!/usr/bin/env node
/**
 * Session Start Logger
 *
 * Usage:
 *   npm run session:start -- --task "..." --agent "codex|claude" --user "name"
 */

import fs from 'fs';
import path from 'path';
import { execSync } from 'child_process';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const REQUIRED_DOCS = [
  'docs/SESSION_README.md',
  'docs/SESSION_STARTUP_CHECKLIST.md',
  'DOCS_POLICY.md',
  'AGENTS.md'
];

function getArgValue(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return null;
  return process.argv[idx + 1];
}

function getBranch() {
  try {
    return execSync('git rev-parse --abbrev-ref HEAD', {
      cwd: projectRoot,
      encoding: 'utf-8'
    }).trim();
  } catch {
    return 'unknown';
  }
}

function checkRequiredDocs() {
  const missing = [];
  for (const relPath of REQUIRED_DOCS) {
    const absPath = path.join(projectRoot, relPath);
    if (!fs.existsSync(absPath)) {
      missing.push(relPath);
    }
  }
  return missing;
}

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function main() {
  const task = getArgValue('--task') || process.env.SESSION_TASK || 'unspecified';
  const agent = getArgValue('--agent') || process.env.SESSION_AGENT || 'unknown';
  const user = getArgValue('--user') || process.env.SESSION_USER || process.env.USERNAME || 'unknown';
  const notes = getArgValue('--notes') || '';

  const missingDocs = checkRequiredDocs();
  if (missingDocs.length) {
    console.error('Missing required docs:');
    missingDocs.forEach(doc => console.error(`- ${doc}`));
    process.exit(1);
  }

  const now = new Date();
  const entry = {
    timestamp: now.toISOString(),
    date: now.toISOString().slice(0, 10),
    branch: getBranch(),
    task,
    agent,
    user,
    notes
  };

  const logDir = path.join(projectRoot, 'docs');
  const logPath = path.join(logDir, 'session-log.jsonl');
  ensureDir(logDir);
  fs.appendFileSync(logPath, `${JSON.stringify(entry)}\n`, 'utf-8');

  console.log('Session start logged.');
  console.log(`- Branch: ${entry.branch}`);
  console.log(`- Task: ${entry.task}`);
  console.log(`- Agent: ${entry.agent}`);
  console.log(`- Log: ${path.relative(projectRoot, logPath)}`);
}

main();
