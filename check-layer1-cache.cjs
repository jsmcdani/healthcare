const fs = require('fs');

const data = JSON.parse(fs.readFileSync('/tmp/layer1.json', 'utf8'));

console.log('=== LAYER 1 CACHE VALIDATION ===');
console.log('Cache Keys:', Object.keys(data).join(', '));
console.log('Total rules:', data.totalRules);
console.log('Active:', data.activeRules);
console.log('Inactive:', data.inactiveRules);
console.log('Total actions:', data.totalActions);
console.log('Source:', data.cacheSource);
console.log('Rules array length:', data.rules?.length);

const withMetadata = data.rules.filter(r => r.Metadata);
const withoutMetadata = data.rules.filter(r => !r.Metadata);

console.log('\n=== METADATA STATS ===');
console.log('With Metadata:', withMetadata.length);
console.log('Without Metadata:', withoutMetadata.length);

if (withMetadata.length > 0) {
  const first = withMetadata[0];
  console.log('\n=== FIRST ENRICHED WORKFLOW ===');
  console.log('Name:', first.name);
  console.log('Object:', first.objectApiName);
  console.log('Active:', first.active);
  console.log('Has Metadata:', !!first.Metadata);
  console.log('Has formula:', !!first.Metadata?.formula);
  console.log('Formula:', first.Metadata?.formula?.substring(0, 100));
  console.log('Actions count:', first.actions?.length);
  if (first.actions && first.actions.length > 0) {
    console.log('First action type:', first.actions[0].type);
    console.log('First action name:', first.actions[0].name);
  }
}
