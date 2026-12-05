// Start server and keep alive
console.log('Starting Servient with static files...');

import('./src/index.js')
  .then(({ main }) => main())
  .then(() => {
    console.log('✅ Server running with dashboard at http://localhost:3001/workflow-dashboard.html');
    setInterval(() => {}, 60000); // Keep alive
    process.on('SIGINT', () => process.exit(0));
  })
  .catch(console.error);