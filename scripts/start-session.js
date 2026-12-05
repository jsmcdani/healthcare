#!/usr/bin/env node
/**
 * Start a logged session and optionally launch the dev server.
 *
 * Usage:
 *   node scripts/start-session.js --task "..." --agent "codex|claude" [--user "name"] [--no-dev]
 */

import { spawnSync } from 'child_process';
import path from 'path';
import readline from 'readline';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function hasFlag(flag) {
  return process.argv.includes(flag);
}

function getArgValue(flag) {
  const idx = process.argv.indexOf(flag);
  if (idx === -1 || idx + 1 >= process.argv.length) return null;
  return process.argv[idx + 1];
}

function run(command, args) {
  const result = spawnSync(command, args, {
    cwd: projectRoot,
    stdio: 'inherit',
    shell: process.platform === 'win32'
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function prompt(question) {
  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout
  });
  return new Promise(resolve => {
    rl.question(question, answer => {
      rl.close();
      resolve(answer.trim());
    });
  });
}

async function main() {
  let task = getArgValue('--task');
  let agent = getArgValue('--agent');
  const user = getArgValue('--user');
  const notes = getArgValue('--notes');
  const noDev = hasFlag('--no-dev');

  if (!task) {
    task = await prompt('Task (required): ');
  }
  if (!agent) {
    agent = await prompt('Agent (codex|claude) (required): ');
  }

  if (!task || !agent) {
    console.error('Missing required fields: task and agent');
    process.exit(1);
  }

  const sessionArgs = ['run', 'session:start', '--', '--task', task, '--agent', agent];
  if (user) sessionArgs.push('--user', user);
  if (notes) sessionArgs.push('--notes', notes);

  run('npm', sessionArgs);

  if (!noDev) {
    run('npm', ['run', 'dev']);
  }
}

main();
