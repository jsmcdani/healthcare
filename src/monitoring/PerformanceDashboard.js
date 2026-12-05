// src/monitoring/PerformanceDashboard.js
import fs from 'fs';
import path from 'path';
import { Logger } from '../utils/logger.js';
import performanceTracker from './PerformanceTracker.js';
import MetricsCollector from './MetricsCollector.js';

/**
 * Performance Dashboard
 * Generates HTML dashboard for performance monitoring
 */
export class PerformanceDashboard {
  constructor(metricsCollector) {
    this.logger = new Logger('PerformanceDashboard');
    this.metricsCollector = metricsCollector;
  }

  generateDashboardHTML() {
    const summary = performanceTracker.getSummary();

    return `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Servient Platform - Performance Dashboard</title>
    <style>
        body {
            font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
            margin: 0;
            padding: 20px;
            background-color: #f5f5f5;
        }
        .container {
            max-width: 1200px;
            margin: 0 auto;
        }
        .header {
            background: white;
            padding: 20px;
            border-radius: 8px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
            margin-bottom: 20px;
        }
        .metrics-grid {
            display: grid;
            grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
            gap: 20px;
            margin-bottom: 20px;
        }
        .metric-card {
            background: white;
            padding: 20px;
            border-radius: 8px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
        }
        .metric-title {
            font-size: 18px;
            font-weight: 600;
            margin-bottom: 10px;
            color: #333;
        }
        .metric-value {
            font-size: 24px;
            font-weight: 700;
            color: #2563eb;
        }
        .metric-subtitle {
            font-size: 14px;
            color: #666;
            margin-top: 5px;
        }
        .chart-container {
            background: white;
            padding: 20px;
            border-radius: 8px;
            box-shadow: 0 2px 4px rgba(0,0,0,0.1);
            margin-bottom: 20px;
        }
        .status-healthy { color: #059669; }
        .status-warning { color: #d97706; }
        .status-critical { color: #dc2626; }
        table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 10px;
        }
        th, td {
            padding: 8px 12px;
            text-align: left;
            border-bottom: 1px solid #e5e7eb;
        }
        th {
            background-color: #f9fafb;
            font-weight: 600;
        }
        .refresh-btn {
            background: #2563eb;
            color: white;
            border: none;
            padding: 10px 20px;
            border-radius: 6px;
            cursor: pointer;
            font-size: 14px;
        }
        .refresh-btn:hover {
            background: #1d4ed8;
        }
    </style>
</head>
<body>
    <div class="container">
        <div class="header">
            <h1>Performance Dashboard</h1>
            <p>Real-time performance monitoring for Servient Platform</p>
            <p>Last updated: <span id="lastUpdate">${new Date().toLocaleString()}</span></p>
            <button class="refresh-btn" onclick="location.reload()">Refresh</button>
        </div>

        <div class="metrics-grid">
            <div class="metric-card">
                <div class="metric-title">Active Operations</div>
                <div class="metric-value">${summary.activeOperations}</div>
                <div class="metric-subtitle">Currently running operations</div>
            </div>

            <div class="metric-card">
                <div class="metric-title">Total Metrics</div>
                <div class="metric-value">${summary.totalMetrics}</div>
                <div class="metric-subtitle">Tracked operation types</div>
            </div>

            ${Object.entries(summary.by_type).map(([type, metrics]) => `
                <div class="metric-card">
                    <div class="metric-title">${type.toUpperCase()} Operations</div>
                    <div class="metric-value">${metrics.totalCalls}</div>
                    <div class="metric-subtitle">
                        Avg: ${metrics.avgDuration.toFixed(0)}ms |
                        Success: ${metrics.successRate.toFixed(1)}%
                    </div>
                </div>
            `).join('')}
        </div>

        ${this.generateServiceBreakdown(summary)}
        ${this.generateTopSlowOperations()}
    </div>

    <script>
        // Auto-refresh every 30 seconds
        setTimeout(() => location.reload(), 30000);

        // Real-time updates via Server-Sent Events
        const eventSource = new EventSource('/api/monitoring/realtime');
        eventSource.onmessage = function(event) {
            const data = JSON.parse(event.data);
            document.getElementById('lastUpdate').textContent = new Date().toLocaleString();
            // Update metrics could be implemented here
        };
    </script>
</body>
</html>`;
  }

  generateServiceBreakdown(summary) {
    return `
        <div class="chart-container">
            <div class="metric-title">Service Performance Breakdown</div>
            <table>
                <thead>
                    <tr>
                        <th>Service</th>
                        <th>Operations</th>
                        <th>Total Calls</th>
                        <th>Avg Duration</th>
                        <th>Success Rate</th>
                        <th>Status</th>
                    </tr>
                </thead>
                <tbody>
                    ${Object.entries(summary.by_type).map(([type, metrics]) => {
                        const status = metrics.successRate > 95 ? 'healthy' :
                                     metrics.successRate > 90 ? 'warning' : 'critical';
                        return `
                            <tr>
                                <td>${type}</td>
                                <td>${metrics.operations}</td>
                                <td>${metrics.totalCalls}</td>
                                <td>${metrics.avgDuration.toFixed(0)}ms</td>
                                <td>${metrics.successRate.toFixed(1)}%</td>
                                <td class="status-${status}">${status}</td>
                            </tr>
                        `;
                    }).join('')}
                </tbody>
            </table>
        </div>
    `;
  }

  generateTopSlowOperations() {
    const allMetrics = performanceTracker.getMetrics();
    const slowOps = [];

    Object.entries(allMetrics).forEach(([type, typeMetrics]) => {
      Object.entries(typeMetrics).forEach(([operation, metrics]) => {
        slowOps.push({
          type,
          operation,
          avgDuration: metrics.avgDuration,
          maxDuration: metrics.maxDuration,
          count: metrics.count
        });
      });
    });

    slowOps.sort((a, b) => b.avgDuration - a.avgDuration);

    return `
        <div class="chart-container">
            <div class="metric-title">Top 10 Slowest Operations</div>
            <table>
                <thead>
                    <tr>
                        <th>Type</th>
                        <th>Operation</th>
                        <th>Avg Duration</th>
                        <th>Max Duration</th>
                        <th>Count</th>
                    </tr>
                </thead>
                <tbody>
                    ${slowOps.slice(0, 10).map(op => `
                        <tr>
                            <td>${op.type}</td>
                            <td>${op.operation}</td>
                            <td>${op.avgDuration.toFixed(0)}ms</td>
                            <td>${op.maxDuration.toFixed(0)}ms</td>
                            <td>${op.count}</td>
                        </tr>
                    `).join('')}
                </tbody>
            </table>
        </div>
    `;
  }

  async saveDashboard(outputPath) {
    const html = this.generateDashboardHTML();
    fs.writeFileSync(outputPath, html);
    this.logger.info(`Performance dashboard saved to ${outputPath}`);
  }
}

export default PerformanceDashboard;