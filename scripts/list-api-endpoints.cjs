#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

function parseArgs(argv) {
  const opts = {
    json: false,
    summaryOnly: false,
    root: process.cwd()
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--json') {
      opts.json = true;
    } else if (arg === '--summary') {
      opts.summaryOnly = true;
    } else if (arg === '--root') {
      const next = argv[i + 1];
      if (!next) {
        throw new Error('--root requires a path argument');
      }
      opts.root = path.resolve(next);
      i += 1;
    } else if (arg.startsWith('-')) {
      console.warn(`Warning: unknown option "${arg}" ignored.`);
    }
  }

  return opts;
}

function collectFiles(baseDir) {
  const results = [];
  for (const entry of fs.readdirSync(baseDir)) {
    const fullPath = path.join(baseDir, entry);
    const stat = fs.statSync(fullPath);
    if (stat.isDirectory()) {
      results.push(...collectFiles(fullPath));
    } else if (entry.endsWith('.js')) {
      results.push(fullPath);
    }
  }
  return results;
}

function scanRoutes(apiDir) {
  const routerPattern = /router\.(get|post|put|delete|patch)\s*\(\s*['"`]([^'"`]+)['"`]/gi;
  const endpoints = new Map();

  for (const file of collectFiles(apiDir)) {
    const relPath = path.relative(process.cwd(), file).replace(/\\/g, '/');
    const contents = fs.readFileSync(file, 'utf8');
    let match;
    while ((match = routerPattern.exec(contents)) !== null) {
      const method = match[1].toUpperCase();
      const routePath = match[2];
      const key = `${method} ${routePath}`;
      if (!endpoints.has(key)) {
        endpoints.set(key, new Set());
      }
      endpoints.get(key).add(relPath);
    }
  }

  return endpoints;
}

function firstSegment(routePath) {
  let segment = routePath.trim();
  if (!segment.startsWith('/')) {
    segment = `/${segment}`;
  }
  segment = segment.replace(/^\/api\//, '');
  segment = segment.replace(/^\//, '');
  if (!segment) {
    return '(root)';
  }
  return segment.split('/')[0];
}

function aliasSegment(segment, files) {
  const sources = [...files];
  if (sources.some((file) => file.endsWith('src/api/promptTestingRoutes.js'))) {
    if (segment === 'scenarios' || segment === 'stats' || segment === 'run-all-tests') {
      return 'prompt-testing';
    }
  }
  return segment;
}

function buildSummary(endpoints) {
  const entries = [...endpoints.keys()].sort((a, b) => a.localeCompare(b));
  const summaryBySegment = new Map();
  const summaryByMethod = new Map();

  for (const key of entries) {
    const [method, ...rest] = key.split(' ');
    const routePath = rest.join(' ');
    const files = endpoints.get(key);
    const segment = aliasSegment(firstSegment(routePath), files);
    summaryBySegment.set(segment, (summaryBySegment.get(segment) || 0) + 1);
    summaryByMethod.set(method, (summaryByMethod.get(method) || 0) + 1);
  }

  return {
    total: entries.length,
    entries,
    segmentSummary: [...summaryBySegment.entries()]
      .map(([segment, count]) => ({ segment, count }))
      .sort((a, b) => a.segment.localeCompare(b.segment)),
    methodSummary: [...summaryByMethod.entries()]
      .map(([method, count]) => ({ method, count }))
      .sort((a, b) => a.method.localeCompare(b.method))
  };
}

function asJsonPayload(summary, endpoints) {
  const detailed = summary.entries.map((key) => ({
    endpoint: key,
    files: [...endpoints.get(key)].sort()
  }));
  return {
    total: summary.total,
    bySegment: summary.segmentSummary,
    byMethod: summary.methodSummary,
    endpoints: detailed
  };
}

function printHuman(summary, endpoints, includeDetail) {
  console.log(`Total unique endpoints: ${summary.total}`);
  console.log('\nBy method:');
  for (const { method, count } of summary.methodSummary) {
    console.log(`  ${method.padEnd(6, ' ')} ${count}`);
  }
  console.log('\nBy first segment:');
  for (const { segment, count } of summary.segmentSummary) {
    console.log(`  ${segment.padEnd(20, ' ')} ${count}`);
  }
  if (!includeDetail) {
    return;
  }
  console.log('\nDetailed endpoints:');
  for (const entry of summary.entries) {
    const [method, ...rest] = entry.split(' ');
    const routePath = rest.join(' ');
    const files = [...endpoints.get(entry)].sort().join(', ');
    console.log(`  ${method.padEnd(6, ' ')} ${routePath}  ->  ${files}`);
  }
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const apiDir = path.join(opts.root, 'src', 'api');
  if (!fs.existsSync(apiDir)) {
    console.error(`Could not find api directory at ${apiDir}`);
    process.exit(1);
  }

  const endpoints = scanRoutes(apiDir);
  const summary = buildSummary(endpoints);

  if (opts.json) {
    const payload = asJsonPayload(summary, endpoints);
    console.log(JSON.stringify(payload, null, 2));
    return;
  }

  printHuman(summary, endpoints, !opts.summaryOnly);
}

main();
