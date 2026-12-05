import express from 'express';
import path from 'path';
import cors from 'cors';

const app = express();

// Basic middleware
app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// Test endpoint
app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Workflow test endpoints (simple mock for now)
app.get('/api/workflows/summary', (req, res) => {
    res.json({
        totalWorkflowRules: 249,
        objectsWithWorkflows: 11,
        activeRules: 249,
        inactiveRules: 0,
        lastDiscovered: new Date().toISOString()
    });
});

const PORT = process.env.PORT || 3001;

app.listen(PORT, () => {
    console.log(`🚀 Quick server running on http://localhost:${PORT}`);
    console.log(`📊 Dashboard available at http://localhost:${PORT}/workflow-dashboard.html`);
});

// Keep the process alive
process.on('SIGTERM', () => {
    console.log('Received SIGTERM, shutting down gracefully');
    process.exit(0);
});

process.on('SIGINT', () => {
    console.log('Received SIGINT, shutting down gracefully'); 
    process.exit(0);
});