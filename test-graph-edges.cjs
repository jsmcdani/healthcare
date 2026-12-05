const fs = require('fs');

// Read the saved JSON output
const d = JSON.parse(fs.readFileSync('C:/Users/jsmcd/MCP/Servient/graph-test-output.json'));

console.log('Success:', d.success);
console.log('Nodes:', d.nodes?.length || 0);
console.log('Edges:', d.edges?.length || 0);

if (d.nodes?.length) {
  const nodeIds = new Set(d.nodes.map(n => n.id));

  if (d.edges?.length) {
    const invalidEdges = d.edges.filter(e => !nodeIds.has(e.from) || !nodeIds.has(e.to));
    console.log('Invalid edges (should be 0):', invalidEdges.length);

    if (invalidEdges.length > 0) {
      console.log('\n❌ Sample invalid edge:');
      console.log(JSON.stringify(invalidEdges[0], null, 2));
      console.log('\nMissing from nodes:', !nodeIds.has(invalidEdges[0].from) ? invalidEdges[0].from : invalidEdges[0].to);
    } else {
      console.log('✅ All edges reference valid nodes - graph should render correctly');
    }
  }

  // Show top nodes
  console.log('\nTop 5 nodes:');
  d.nodes.slice(0, 5).forEach(n => {
    console.log(`  ${n.id}: ${n.label} (degree: ${n.degree || 'N/A'})`);
  });
}
