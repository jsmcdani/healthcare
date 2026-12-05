#!/usr/bin/env node
/**
 * Build compliance registries from source configs.
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

const stepsPath = path.join(projectRoot, 'src', 'services', 'metadata-analytics', 'config', 'steps.json');
const recipesDir = path.join(projectRoot, 'src', 'services', 'metadata-analytics', 'config', 'recipes');
const appsDir = path.join(projectRoot, 'src', 'services', 'metadata-analytics', 'config', 'apps');
const complianceDir = path.join(projectRoot, 'compliance', 'registries');

function ensureDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

function listRecipeFiles(dirPath) {
  if (!fs.existsSync(dirPath)) return [];
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  const files = [];
  entries.forEach(entry => {
    const fullPath = path.join(dirPath, entry.name);
    if (entry.isDirectory()) {
      files.push(...listRecipeFiles(fullPath));
    } else if (entry.name.endsWith('.recipe.json')) {
      files.push(fullPath);
    }
  });
  return files;
}

function buildStepsRegistry() {
  const stepsData = readJson(stepsPath);
  const steps = (stepsData.steps || []).map(step => ({
    id: step.id,
    description: step.description || '',
    inputs: Object.keys(step.params || {}),
    outputs: step.returns ? [step.returns] : [],
    tools: [],
    sideEffects: []
  }));
  return { version: stepsData.version || '1.0.0', steps };
}

function buildRecipesRegistry() {
  const recipeFiles = [
    ...listRecipeFiles(recipesDir),
    ...listRecipeFiles(appsDir)
  ];

  const recipes = [];
  for (const filePath of recipeFiles) {
    const recipe = readJson(filePath);
    const steps = (recipe.steps || []).map(step => step.step || step.id).filter(Boolean);
    recipes.push({
      id: recipe.id || path.basename(filePath, '.recipe.json'),
      description: recipe.description || '',
      steps,
      branches: []
    });
  }

  return { version: '1.0.0', recipes };
}

function buildMotifsRegistry() {
  const motifs = [];
  if (!fs.existsSync(appsDir)) {
    return { version: '1.0.0', motifs };
  }

  const appDirs = fs.readdirSync(appsDir, { withFileTypes: true })
    .filter(entry => entry.isDirectory())
    .map(entry => entry.name);

  for (const appId of appDirs) {
    const appPath = path.join(appsDir, appId);
    const motifPath = path.join(appPath, 'motif.json');
    const hasMotif = fs.existsSync(motifPath);
    const motif = hasMotif ? readJson(motifPath) : {};
    const recipeFiles = listRecipeFiles(path.join(appPath, 'recipes'));
    const recipeIds = recipeFiles.map(filePath => {
      const recipe = readJson(filePath);
      return recipe.id || path.basename(filePath, '.recipe.json');
    });

    motifs.push({
      id: motif.appId || appId,
      description: motif.description || '',
      intents: motif.intents || [],
      recipes: recipeIds,
      toolAllowlist: motif.toolAllowlist || [],
      hasMotif
    });
  }

  return { version: '1.0.0', motifs };
}

function writeRegistry(name, data) {
  ensureDir(complianceDir);
  const outPath = path.join(complianceDir, name);
  fs.writeFileSync(outPath, JSON.stringify(data, null, 2) + '\n', 'utf-8');
}

function main() {
  const steps = buildStepsRegistry();
  const recipes = buildRecipesRegistry();
  const motifs = buildMotifsRegistry();

  writeRegistry('steps.json', steps);
  writeRegistry('recipes.json', recipes);
  writeRegistry('motifs.json', motifs);

  console.log('Compliance registries updated.');
  console.log('- compliance/registries/steps.json');
  console.log('- compliance/registries/recipes.json');
  console.log('- compliance/registries/motifs.json');
}

main();
