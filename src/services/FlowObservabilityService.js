/**
 * Flow Observability Service
 *
 * Provides comprehensive Flow fault investigation and root cause analysis.
 * Integrates Loki log aggregation with Salesforce metadata for deep troubleshooting.
 *
 * Features:
 * - 9-section fault investigation
 * - Root cause analysis with confidence scoring
 * - Timeline construction
 * - Remediation recommendations
 * - Version history correlation
 * - Similar incident detection
 * - Mermaid diagram generation
 */

import axios from 'axios';

class FlowObservabilityService {
  constructor(orchestrator) {
    this.orchestrator = orchestrator;
    this.serviceName = 'FlowObservabilityService';
    this.logger = orchestrator.logger;
    this.initialized = false;

    // Service configuration
    this.config = {
      lokiUrl: process.env.LOKI_FLOW_URL || 'http://loki-flow:3101',
      defaultTimeRange: '24h',
      maxFaults: 1000,
    };
  }

  async initialize() {
    try {
      this.logger.info('Initializing FlowObservabilityService');

      // Verify Loki is available
      try {
        await axios.get(`${this.config.lokiUrl}/ready`, { timeout: 5000 });
        this.logger.info(`Connected to Loki at ${this.config.lokiUrl}`);
      } catch (error) {
        this.logger.warn(`Loki not available at ${this.config.lokiUrl}: ${error.message}`);
        this.logger.warn('Flow Observability will work with limited functionality');
      }

      this.initialized = true;
      this.logger.info('FlowObservabilityService initialized successfully');

      return { success: true, service: this.serviceName };
    } catch (error) {
      this.logger.error('Failed to initialize FlowObservabilityService:', error);
      throw error;
    }
  }

  /**
   * Comprehensive Flow fault investigation
   *
   * @param {Object} params - Investigation parameters
   * @param {string} params.orgId - Salesforce org ID (18-char)
   * @param {string} params.flowName - Flow API name
   * @param {string} params.faultId - Optional specific fault ID
   * @param {string} params.timeRange - Time range (e.g., "24h", "7d")
   * @param {boolean} params.includeVersionHistory - Include version history
   * @param {boolean} params.includeSimilarIncidents - Search for similar incidents
   * @param {boolean} params.generateDiagram - Generate Mermaid diagram
   * @param {Object} context - Execution context (orgId, userId)
   * @returns {Object} Investigation result with 9 sections
   */
  async investigateFlow(params, context = {}) {
    const {
      orgId,
      flowName,
      faultId,
      timeRange = this.config.defaultTimeRange,
      includeVersionHistory = true,
      includeSimilarIncidents = true,
      generateDiagram = true,
    } = params;

    this.logger.info(`Starting Flow investigation: ${flowName} in org ${orgId}`);

    const investigation = {
      flowName,
      orgId,
      timestamp: new Date().toISOString(),
      sections: {},
    };

    try {
      // Get Salesforce connection via MultiOrgSalesforceService
      const sfService = this.orchestrator.multiOrgSalesforceService;
      if (!sfService) {
        throw new Error('MultiOrgSalesforceService not available');
      }

      const conn = await sfService.getConnection(orgId);

      // SECTION 1: Fault Summary from Loki
      this.logger.info('  📊 Querying Loki for fault data...');
      investigation.sections.faultSummary = await this.getFaultSummary(
        flowName,
        orgId,
        timeRange
      );

      // SECTION 2: Flow Metadata from Salesforce
      this.logger.info('  📋 Fetching Flow metadata from Salesforce...');
      investigation.sections.flowMetadata = await this.getFlowMetadata(
        conn,
        flowName
      );

      // SECTION 3: Version History (if enabled)
      if (includeVersionHistory) {
        this.logger.info('  📚 Analyzing Flow version history...');
        investigation.sections.versionHistory = await this.getFlowVersionHistory(
          conn,
          flowName,
          investigation.sections.faultSummary.firstSeen
        );
      }

      // SECTION 4: Affected Users & Records
      this.logger.info('  👥 Identifying affected users and records...');
      investigation.sections.affectedEntities = await this.getAffectedEntities(
        investigation.sections.faultSummary.faults || [],
        conn
      );

      // SECTION 5: Timeline Analysis
      this.logger.info('  ⏰ Building timeline of events...');
      investigation.sections.timeline = await this.buildTimeline(
        investigation.sections.faultSummary,
        investigation.sections.versionHistory,
        orgId
      );

      // SECTION 6: Root Cause Analysis
      this.logger.info('  🎯 Performing root cause analysis...');
      investigation.sections.rootCause = await this.analyzeRootCause(
        investigation.sections
      );

      // SECTION 7: Similar Incidents (if enabled)
      if (includeSimilarIncidents) {
        this.logger.info('  🔗 Searching for similar past incidents...');
        investigation.sections.similarIncidents = await this.findSimilarIncidents(
          investigation.sections.faultSummary,
          orgId
        );
      }

      // SECTION 8: Remediation Recommendations
      this.logger.info('  💡 Generating remediation recommendations...');
      investigation.sections.remediation = await this.generateRemediation(
        investigation.sections
      );

      // SECTION 9: Mermaid Diagram (if enabled)
      if (generateDiagram && investigation.sections.flowMetadata.definition) {
        this.logger.info('  🎨 Generating Flow diagram...');
        investigation.sections.diagram = await this.generateFlowDiagram(
          investigation.sections.flowMetadata,
          investigation.sections.faultSummary
        );
      }

      // Format final report
      const report = this.formatInvestigationReport(investigation);

      this.logger.info(`✅ Investigation complete for ${flowName}`);
      return {
        success: true,
        investigation,
        report,
      };
    } catch (error) {
      this.logger.error(`❌ Investigation failed:`, {
        flowName,
        orgId,
        error: error.message,
      });
      return {
        success: false,
        error: error.message,
        stack: error.stack,
      };
    }
  }

  /**
   * Query Loki for Flow fault data
   */
  async getFaultSummary(flowName, orgId, timeRange) {
    const timeRangeMs = this.parseTimeRange(timeRange);
    const startTime = Date.now() - timeRangeMs;

    // Build LogQL query
    const query = `{job="flow-faults", orgId="${orgId}"} |= "${flowName}" | json`;

    try {
      const response = await axios.get(`${this.config.lokiUrl}/loki/api/v1/query_range`, {
        params: {
          query,
          start: Math.floor(startTime * 1000000), // nanoseconds
          end: Math.floor(Date.now() * 1000000),
          limit: this.config.maxFaults,
        },
        timeout: 30000,
      });

      const faults = [];
      const errorTypes = {};
      const affectedElements = new Set();
      const affectedUsers = new Set();

      if (response.data?.data?.result?.length > 0) {
        for (const stream of response.data.data.result) {
          for (const [timestamp, logLine] of stream.values) {
            try {
              const log = JSON.parse(logLine);

              faults.push({
                timestamp: new Date(parseInt(timestamp) / 1000000),
                element: log.flow?.element,
                error: log.error?.message,
                exception: log.error?.exception,
                userId: log.user?.id,
                flowVersion: log.flow?.versionNumber,
              });

              // Aggregate data
              if (log.error?.message) {
                errorTypes[log.error.message] = (errorTypes[log.error.message] || 0) + 1;
              }
              if (log.flow?.element) {
                affectedElements.add(log.flow.element);
              }
              if (log.user?.id) {
                affectedUsers.add(log.user.id);
              }
            } catch (e) {
              // Skip malformed log entries
            }
          }
        }
      }

      // Sort faults by timestamp
      faults.sort((a, b) => a.timestamp - b.timestamp);

      return {
        totalFaults: faults.length,
        timeRange,
        firstSeen: faults.length > 0 ? faults[0].timestamp : null,
        lastSeen: faults.length > 0 ? faults[faults.length - 1].timestamp : null,
        faults,
        errorTypes,
        affectedElements: Array.from(affectedElements),
        affectedUsers: Array.from(affectedUsers),
        faultsPerHour: this.calculateFaultsPerHour(faults),
        trend: this.determineTrend(faults),
      };
    } catch (error) {
      this.logger.error('Error querying Loki:', error.message);
      return {
        totalFaults: 0,
        timeRange,
        error: error.message,
        note: 'Loki unavailable - showing limited data from Salesforce only',
      };
    }
  }

  /**
   * Get Flow metadata from Salesforce
   */
  async getFlowMetadata(conn, flowName) {
    try {
      // Query FlowDefinitionView for active version
      const flowDef = await conn.query(`
        SELECT
          ApiName,
          Label,
          Description,
          ActiveVersionId,
          LatestVersionId,
          ProcessType,
          TriggerType,
          Builder
        FROM FlowDefinitionView
        WHERE ApiName = '${flowName}'
        LIMIT 1
      `);

      if (flowDef.records.length === 0) {
        return { error: `Flow not found: ${flowName}` };
      }

      const flow = flowDef.records[0];

      // Get active version details
      let activeVersion = null;
      if (flow.ActiveVersionId) {
        const versionQuery = await conn.query(`
          SELECT
            VersionNumber,
            Status,
            RunInMode,
            LastModifiedDate,
            LastModifiedBy.Name
          FROM FlowVersionView
          WHERE FlowDefinitionViewId = '${flow.ActiveVersionId}'
          LIMIT 1
        `);

        if (versionQuery.records.length > 0) {
          activeVersion = versionQuery.records[0];
        }
      }

      // Get Flow definition (for diagram generation)
      let flowMetadata = null;
      try {
        flowMetadata = await conn.metadata.read('Flow', flowName);
      } catch (error) {
        this.logger.warn(`Could not read Flow metadata: ${error.message}`);
      }

      return {
        apiName: flow.ApiName,
        label: flow.Label,
        description: flow.Description,
        processType: flow.ProcessType,
        triggerType: flow.TriggerType,
        builder: flow.Builder,
        activeVersion: activeVersion,
        definition: flowMetadata,
      };
    } catch (error) {
      this.logger.error('Error fetching Flow metadata:', error.message);
      return { error: error.message };
    }
  }

  /**
   * Get Flow version history
   */
  async getFlowVersionHistory(conn, flowName, sinceDate) {
    try {
      // Query all versions since the first fault
      const sinceDateStr = sinceDate
        ? new Date(sinceDate.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString() // 7 days before first fault
        : new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString(); // Last 30 days

      const versions = await conn.query(`
        SELECT
          VersionNumber,
          Status,
          RunInMode,
          LastModifiedDate,
          LastModifiedBy.Name,
          Description
        FROM FlowVersionView
        WHERE DurableId LIKE '%${flowName}%'
          AND LastModifiedDate >= ${sinceDateStr}
        ORDER BY LastModifiedDate DESC
        LIMIT 50
      `);

      return {
        totalVersions: versions.records.length,
        versions: versions.records.map(v => ({
          version: v.VersionNumber,
          status: v.Status,
          modifiedDate: v.LastModifiedDate,
          modifiedBy: v.LastModifiedBy?.Name,
          description: v.Description,
        })),
      };
    } catch (error) {
      this.logger.error('Error fetching version history:', error.message);
      return { error: error.message };
    }
  }

  /**
   * Identify affected users and records
   */
  async getAffectedEntities(faults, conn) {
    const users = new Set();
    const userDetails = {};

    // Extract unique user IDs
    faults.forEach(fault => {
      if (fault.userId) {
        users.add(fault.userId);
      }
    });

    // Fetch user details
    if (users.size > 0) {
      try {
        const userIds = Array.from(users).slice(0, 50); // Limit to 50 users
        const userQuery = await conn.query(`
          SELECT Id, Name, Email, Username, Profile.Name
          FROM User
          WHERE Id IN ('${userIds.join("','")}')
        `);

        userQuery.records.forEach(user => {
          userDetails[user.Id] = {
            name: user.Name,
            email: user.Email,
            username: user.Username,
            profile: user.Profile?.Name,
            faultCount: faults.filter(f => f.userId === user.Id).length,
          };
        });
      } catch (error) {
        this.logger.error('Error fetching user details:', error.message);
      }
    }

    return {
      totalUsers: users.size,
      users: userDetails,
    };
  }

  /**
   * Build timeline of events
   */
  async buildTimeline(faultSummary, versionHistory, orgId) {
    const events = [];

    // Add version changes to timeline
    if (versionHistory && versionHistory.versions) {
      versionHistory.versions.forEach(version => {
        events.push({
          time: new Date(version.modifiedDate),
          type: 'deployment',
          description: `Flow v${version.version} deployed`,
          details: `By ${version.modifiedBy}, Status: ${version.status}`,
        });
      });
    }

    // Add first fault
    if (faultSummary.firstSeen) {
      events.push({
        time: faultSummary.firstSeen,
        type: 'fault',
        description: `First fault detected`,
        details: `Element: ${faultSummary.affectedElements[0] || 'Unknown'}`,
      });
    }

    // Add peak fault period
    if (faultSummary.faultsPerHour) {
      const peakHour = Object.entries(faultSummary.faultsPerHour)
        .reduce((max, [hour, count]) => count > (max.count || 0) ? { hour, count } : max, {});

      if (peakHour.hour) {
        events.push({
          time: new Date(parseInt(peakHour.hour) * 3600000),
          type: 'peak',
          description: `Peak fault period`,
          details: `${peakHour.count} faults in this hour`,
        });
      }
    }

    // Sort timeline
    events.sort((a, b) => a.time - b.time);

    return { events };
  }

  /**
   * Analyze root cause based on all data
   */
  async analyzeRootCause(sections) {
    const { faultSummary, flowMetadata, versionHistory, affectedEntities, timeline } = sections;

    const analysis = {
      confidence: 'medium',
      rootCause: null,
      evidence: [],
    };

    // Pattern 1: Version change coincides with faults
    if (versionHistory && versionHistory.versions.length > 0 && faultSummary.firstSeen) {
      const recentDeployment = versionHistory.versions.find(v => {
        const deployTime = new Date(v.modifiedDate);
        const timeDiff = Math.abs(faultSummary.firstSeen - deployTime);
        return timeDiff < 2 * 60 * 60 * 1000; // Within 2 hours
      });

      if (recentDeployment) {
        analysis.rootCause = `Flow version ${recentDeployment.version} deployment likely caused faults`;
        analysis.evidence.push(`Version ${recentDeployment.version} deployed ${this.formatTimeDiff(faultSummary.firstSeen, new Date(recentDeployment.modifiedDate))} before first fault`);
        analysis.confidence = 'high';
      }
    }

    // Pattern 2: Specific error type dominates
    if (faultSummary.errorTypes) {
      const errors = Object.entries(faultSummary.errorTypes);
      if (errors.length > 0) {
        const sortedErrors = errors.sort((a, b) => b[1] - a[1]);
        const [topError, count] = sortedErrors[0];
        const percentage = (count / faultSummary.totalFaults) * 100;

        if (percentage > 80) {
          analysis.evidence.push(`${percentage.toFixed(0)}% of faults have same error: "${topError}"`);

          // Parse common error patterns
          if (topError.includes('REQUIRED_FIELD_MISSING')) {
            const fieldMatch = topError.match(/Required fields are missing: \[([^\]]+)\]/);
            if (fieldMatch) {
              analysis.rootCause = `Required field missing: ${fieldMatch[1]}`;
              analysis.evidence.push('Likely a validation rule or required field was added recently');
              analysis.confidence = 'high';
            }
          } else if (topError.includes('UNABLE_TO_LOCK_ROW')) {
            analysis.rootCause = 'Record locking contention';
            analysis.evidence.push('Multiple processes trying to update same records simultaneously');
          }
        }
      }
    }

    // Pattern 3: Single user responsible
    if (affectedEntities.totalUsers === 1) {
      const userId = Object.keys(affectedEntities.users)[0];
      const user = affectedEntities.users[userId];
      analysis.evidence.push(`All faults from single user: ${user.name} (${user.profile})`);
      analysis.rootCause = analysis.rootCause || 'User-specific issue or testing';
    }

    // Pattern 4: Fault trend increasing
    if (faultSummary.trend === 'increasing') {
      analysis.evidence.push('Fault rate increasing over time (cascading failure pattern)');
    }

    // Default if no pattern found
    if (!analysis.rootCause) {
      analysis.rootCause = 'Root cause unclear - requires manual investigation';
      analysis.confidence = 'low';
    }

    return analysis;
  }

  /**
   * Find similar past incidents
   */
  async findSimilarIncidents(faultSummary, orgId) {
    // Query Loki for similar error patterns in past 30 days
    const similar = [];

    // For now, return placeholder - will implement incident database in Phase 2
    return {
      found: 0,
      incidents: similar,
      note: 'Incident database not yet implemented (Phase 2 milestone)',
    };
  }

  /**
   * Generate remediation recommendations
   */
  async generateRemediation(sections) {
    const recommendations = [];

    const { rootCause, faultSummary, versionHistory } = sections;

    // Recommendation based on root cause
    if (rootCause.rootCause && rootCause.rootCause.includes('version')) {
      recommendations.push({
        priority: 'immediate',
        action: 'Roll back Flow to previous version',
        steps: [
          'Deactivate current version',
          `Activate previous stable version (v${versionHistory?.versions?.[1]?.version || 'N-1'})`,
          'Monitor for fault reduction',
        ],
      });
    }

    if (rootCause.rootCause && rootCause.rootCause.includes('Required field missing')) {
      recommendations.push({
        priority: 'immediate',
        action: 'Fix field validation in Flow',
        steps: [
          'Add Decision element to check if field has value',
          'If field missing, set default value or skip email',
          'Alternatively, update form/process to require field earlier',
        ],
      });
    }

    // General recommendations
    recommendations.push({
      priority: 'short-term',
      action: 'Add error handling to Flow',
      steps: [
        'Wrap fault-prone elements in Fault Path',
        'Add error logging for troubleshooting',
        'Send admin notification on repeated failures',
      ],
    });

    if (faultSummary.trend === 'increasing') {
      recommendations.push({
        priority: 'immediate',
        action: 'Monitor and potentially disable Flow',
        steps: [
          'If faults continue increasing, consider temporarily disabling',
          'Prevent customer impact while investigating',
          'Set up alert for when safe to re-enable',
        ],
      });
    }

    return { recommendations };
  }

  /**
   * Generate Mermaid diagram of Flow
   */
  async generateFlowDiagram(flowMetadata, faultSummary) {
    // Simplified diagram generation - full implementation would parse Flow XML
    const diagram = [
      'graph TD',
      '  Start([Start]) --> Element1[Element 1]',
    ];

    // Highlight fault elements
    if (faultSummary.affectedElements) {
      faultSummary.affectedElements.forEach(element => {
        diagram.push(`  ${element}:::faultNode`);
      });
      diagram.push('  classDef faultNode fill:#ff6b6b,stroke:#c92a2a,stroke-width:3px');
    }

    return {
      mermaid: diagram.join('\n'),
      note: 'Simplified diagram - full Flow XML parsing in future enhancement',
    };
  }

  /**
   * Format investigation report for output
   */
  formatInvestigationReport(investigation) {
    const { sections } = investigation;

    let report = `# 🔍 Flow Fault Investigation: ${investigation.flowName}\n\n`;
    report += `**Organization:** ${investigation.orgId}\n`;
    report += `**Investigation Time:** ${investigation.timestamp}\n\n`;
    report += `---\n\n`;

    // Fault Summary
    if (sections.faultSummary) {
      const fs = sections.faultSummary;
      report += `## 📊 Fault Summary\n\n`;
      report += `- **Total Faults:** ${fs.totalFaults}\n`;
      report += `- **Time Range:** ${fs.timeRange}\n`;
      report += `- **First Seen:** ${fs.firstSeen ? fs.firstSeen.toISOString() : 'N/A'}\n`;
      report += `- **Last Seen:** ${fs.lastSeen ? fs.lastSeen.toISOString() : 'N/A'}\n`;
      report += `- **Affected Elements:** ${fs.affectedElements.join(', ')}\n`;
      report += `- **Affected Users:** ${fs.affectedUsers.length}\n`;
      report += `- **Trend:** ${fs.trend}\n\n`;

      if (Object.keys(fs.errorTypes || {}).length > 0) {
        report += `### Error Types:\n`;
        Object.entries(fs.errorTypes)
          .sort((a, b) => b[1] - a[1])
          .forEach(([error, count]) => {
            report += `- ${error}: ${count} occurrences\n`;
          });
        report += `\n`;
      }
    }

    // Timeline
    if (sections.timeline) {
      report += `## 🕐 Timeline of Events\n\n`;
      sections.timeline.events.forEach(event => {
        report += `- **${event.time.toISOString()}** - ${event.type.toUpperCase()}: ${event.description}\n`;
        if (event.details) {
          report += `  - ${event.details}\n`;
        }
      });
      report += `\n`;
    }

    // Root Cause
    if (sections.rootCause) {
      report += `## 🎯 Root Cause Analysis\n\n`;
      report += `**Confidence:** ${sections.rootCause.confidence}\n\n`;
      report += `**Root Cause:** ${sections.rootCause.rootCause}\n\n`;

      if (sections.rootCause.evidence.length > 0) {
        report += `### Evidence:\n`;
        sections.rootCause.evidence.forEach(evidence => {
          report += `- ${evidence}\n`;
        });
        report += `\n`;
      }
    }

    // Remediation
    if (sections.remediation) {
      report += `## 💡 Remediation Recommendations\n\n`;
      sections.remediation.recommendations.forEach((rec, i) => {
        report += `### ${i + 1}. ${rec.action} (Priority: ${rec.priority})\n\n`;
        rec.steps.forEach(step => {
          report += `- ${step}\n`;
        });
        report += `\n`;
      });
    }

    // Diagram
    if (sections.diagram) {
      report += `## 🎨 Flow Diagram\n\n`;
      report += `\`\`\`mermaid\n${sections.diagram.mermaid}\n\`\`\`\n\n`;
      if (sections.diagram.note) {
        report += `*${sections.diagram.note}*\n\n`;
      }
    }

    // Similar Incidents
    if (sections.similarIncidents && sections.similarIncidents.found > 0) {
      report += `## 📈 Similar Past Incidents\n\n`;
      report += `Found ${sections.similarIncidents.found} similar incidents:\n\n`;
      sections.similarIncidents.incidents.forEach(incident => {
        report += `- **Incident #${incident.id}**: ${incident.description}\n`;
      });
    }

    return report;
  }

  // Helper functions

  parseTimeRange(timeRange) {
    const match = timeRange.match(/^(\d+)([hdw])$/);
    if (!match) return 24 * 60 * 60 * 1000; // Default 24h

    const value = parseInt(match[1]);
    const unit = match[2];

    switch (unit) {
      case 'h': return value * 60 * 60 * 1000;
      case 'd': return value * 24 * 60 * 60 * 1000;
      case 'w': return value * 7 * 24 * 60 * 60 * 1000;
      default: return 24 * 60 * 60 * 1000;
    }
  }

  calculateFaultsPerHour(faults) {
    const hourCounts = {};

    faults.forEach(fault => {
      const hour = Math.floor(fault.timestamp.getTime() / (60 * 60 * 1000));
      hourCounts[hour] = (hourCounts[hour] || 0) + 1;
    });

    return hourCounts;
  }

  determineTrend(faults) {
    if (faults.length < 10) return 'insufficient_data';

    const halfPoint = Math.floor(faults.length / 2);
    const firstHalf = faults.slice(0, halfPoint).length;
    const secondHalf = faults.slice(halfPoint).length;

    if (secondHalf > firstHalf * 1.5) return 'increasing';
    if (secondHalf < firstHalf * 0.5) return 'decreasing';
    return 'stable';
  }

  formatTimeDiff(time1, time2) {
    const diff = Math.abs(time1 - time2);
    const minutes = Math.floor(diff / (60 * 1000));
    const hours = Math.floor(minutes / 60);

    if (hours > 0) {
      return `${hours}h ${minutes % 60}m`;
    }
    return `${minutes}m`;
  }

  /**
   * Correlate Flow fault across multiple systems
   *
   * Wraps flow-correlation-engine.js from PROD Milestone 1.2
   *
   * @param {Object} faultEvent - Primary fault event
   * @param {Object} options - Correlation options
   * @returns {Object} Correlation result with timeline and hypotheses
   */
  async correlateFlowFault(faultEvent, options = {}) {
    this.logger.info(`Starting cross-system correlation for ${faultEvent.flowName}`);

    try {
      // Dynamic import of CommonJS module
      const { FlowCorrelationEngine } = await import('../../flow-correlation-engine.js');

      // Create correlation engine
      const engine = new FlowCorrelationEngine(
        null, // OrgRegistry not needed - we use MultiOrgSalesforceService
        this.config.lokiUrl,
        process.env.PROMETHEUS_URL || null
      );

      // Perform correlation
      const correlation = await engine.correlateFault(faultEvent, options);

      return {
        success: true,
        correlation,
      };
    } catch (error) {
      this.logger.error(`Correlation failed:`, {
        flowName: faultEvent.flowName,
        error: error.message,
      });
      return {
        success: false,
        error: error.message,
        stack: error.stack,
      };
    }
  }

  /**
   * Analyze historical Flow fault patterns
   *
   * Wraps flow-history-tool.js from PROD Milestone 1.3
   *
   * @param {Object} params - Analysis parameters
   * @param {Object} context - Execution context
   * @returns {Object} Historical analysis with trends and recommendations
   */
  async analyzeFlowHistory(params, context = {}) {
    const {
      orgId,
      flowName = null,
      timeRange = '30d',
      compareWithPreviousPeriod = true,
      includeTimePatterns = true,
      includeUserPatterns = true,
      includeSeasonalPatterns = true,
    } = params;

    this.logger.info(`Starting historical analysis: ${timeRange} for ${orgId}`);

    try {
      // Dynamic import of CommonJS module
      const { flowHistory } = await import('../../flow-history-tool.js');

      // Build context for flow_history tool
      const toolContext = {
        orgRegistry: null, // Not used
        lokiUrl: this.config.lokiUrl,
      };

      // Call flow_history tool
      const result = await flowHistory(
        {
          orgId,
          flowName,
          timeRange,
          compareWithPreviousPeriod,
          includeTimePatterns,
          includeUserPatterns,
          includeSeasonalPatterns,
        },
        toolContext
      );

      if (result.success) {
        this.logger.info(`✅ Historical analysis complete: ${result.analysis.summary.totalFaults} faults analyzed`);
      }

      return result;
    } catch (error) {
      this.logger.error(`Historical analysis failed:`, {
        orgId,
        flowName,
        error: error.message,
      });
      return {
        success: false,
        error: error.message,
        stack: error.stack,
      };
    }
  }

  /**
   * Get service statistics
   */
  getStats() {
    return {
      serviceName: this.serviceName,
      initialized: this.initialized,
      lokiUrl: this.config.lokiUrl,
      defaultTimeRange: this.config.defaultTimeRange,
      features: {
        investigation: true,
        correlation: true,
        historicalAnalysis: true,
      },
    };
  }
}

export default FlowObservabilityService;
