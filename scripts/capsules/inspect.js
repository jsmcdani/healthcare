#!/usr/bin/env node
/**
 * Capsule inspector CLI
 * Usage: node scripts/capsules/inspect.js --capsule cap_123 --org 00D... [--baseUrl http://localhost:4200]
 */

import axios from 'axios';

function parseArgs(argv) {
  const args = {};
  for (let i = 2; i < argv.length; i++) {
    const arg = argv[i];
    if (arg.startsWith('--')) {
      const key = arg.slice(2);
      const value =
        argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[++i] : true;
      args[key] = value;
    }
  }
  return args;
}

function formatDuration(start, end) {
  if (!start || !end) return '-';
  try {
    const delta = new Date(end) - new Date(start);
    if (Number.isNaN(delta)) return '-';
    return `${delta} ms`;
  } catch {
    return '-';
  }
}

function printLine(label, value) {
  console.log(`${label.padEnd(16)}: ${value ?? '-'}`);
}

function printPrereqs(preRequests = []) {
  if (!Array.isArray(preRequests) || preRequests.length === 0) {
    console.log('Prereqs        : (none recorded)');
    return;
  }
  console.log('Prereqs        :');
  preRequests.forEach((entry, idx) => {
    const status = entry.status || 'unknown';
    const duration = formatDuration(entry.startedAt, entry.completedAt);
    const label = entry.description || entry.id || `#${idx + 1}`;
    console.log(
      `  - ${label} [${status}] duration=${duration} result=${entry.resultRef || '-'}`
    );
    if (entry.error) {
      console.log(`      error: ${entry.error}`);
    }
  });
}

async function main() {
  const args = parseArgs(process.argv);
  const capsuleId = args.capsule || args.id;
  const orgId = args.org || args.orgId;
  const baseUrl = args.baseUrl || 'http://localhost:4200';

  if (!capsuleId || !orgId) {
    console.error(
      'Usage: node scripts/capsules/inspect.js --capsule <capsuleId> --org <orgId> [--baseUrl http://localhost:4200]'
    );
    process.exit(1);
  }

  const url = `${baseUrl.replace(/\/$/, '')}/api/analytics/capsules/${encodeURIComponent(
    capsuleId
  )}?orgId=${encodeURIComponent(orgId)}`;

  try {
    const response = await axios.get(url, {
      headers: { 'Content-Type': 'application/json' },
      timeout: 15000
    });
    if (!response.data?.success) {
      console.error('Capsule fetch failed:', response.data?.error);
      process.exit(1);
    }
    const capsule = response.data.capsule;
    printLine('Capsule ID', capsule.capsuleId);
    printLine('Org ID', capsule.orgId);
    printLine('App ID', capsule.appId);
    printLine('User ID', capsule.userId);
    printLine('Created At', capsule.createdAt);
    printLine('Updated At', capsule.updatedAt);
    printPrereqs(capsule.preRequests);
  } catch (error) {
    if (error.response) {
      console.error(
        `Capsule fetch failed (${error.response.status}):`,
        error.response.data?.error || error.response.data
      );
    } else {
      console.error('Capsule fetch failed:', error.message);
    }
    process.exit(1);
  }
}

main();
