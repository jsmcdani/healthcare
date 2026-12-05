/**
 * Permission Analysis API Routes
 * Multi-phase analysis with executable plans
 */

import { Router } from 'express';
import PermissionSetAnalysisService from '../../services/PermissionSetAnalysisService.js';
import PermissionExecutionService from '../../services/PermissionExecutionService.js';

export default function permissionAnalysisRoutes(orchestrator, eventSystem) {
    const router = Router();

    /**
     * POST /api/permission-analysis/analyze
     * Run full permission consolidation analysis with recommendations
     */
    router.post('/permission-analysis/analyze', async (req, res) => {
        try {
            const orgId = req.headers['x-org-id'] || req.body.orgId;
            if (!orgId) {
                return res.status(400).json({ success: false, error: 'Missing orgId' });
            }

            if (!orchestrator.permissionSetAnalysisService) {
                return res.status(503).json({
                    success: false,
                    error: 'PermissionSetAnalysisService is not available'
                });
            }

            // Run drift analysis
            const analysisReport = await orchestrator.permissionSetAnalysisService.analyzePermissionConsolidation(
                orgId,
                req.body.options || {}
            );

            // Generate consolidation recommendations
            let consolidationRecommendations = null;
            if (orchestrator.permissionRecommendationService) {
                try {
                    consolidationRecommendations = await orchestrator.permissionRecommendationService.generateConsolidationRecommendations(
                        orgId,
                        req.body.options || {}
                    );
                } catch (error) {
                    console.error('⚠️ Consolidation recommendations failed:', error.message);
                    // Continue without recommendations
                }
            }

            // Combine analysis + recommendations
            const completeReport = {
                ...analysisReport,
                consolidation: consolidationRecommendations
            };

            res.json({ success: true, data: completeReport });

        } catch (error) {
            console.error('❌ Permission analysis error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * GET /api/permission-analysis/report
     * Get latest analysis report
     */
    router.get('/permission-analysis/report', async (req, res) => {
        try {
            const orgId = req.headers['x-org-id'];
            if (!orgId) {
                return res.status(400).json({ success: false, error: 'Missing orgId header' });
            }

            const db = req.app.locals.db;
            const collection = db.collection(`org_${orgId}_permission_analysis`);

            // Get latest analysis
            const cursor = await db.query(`
                FOR doc IN ${collection.name}
                SORT doc.analyzedAt DESC
                LIMIT 1
                RETURN doc
            `);
            const reports = await cursor.all();

            if (reports.length === 0) {
                return res.status(404).json({ success: false, error: 'No analysis report found' });
            }

            res.json({ success: true, data: reports[0] });

        } catch (error) {
            console.error('❌ Get analysis report error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * GET /api/permission-analysis/issues
     * Get issues by category or severity
     */
    router.get('/permission-analysis/issues', async (req, res) => {
        try {
            const orgId = req.headers['x-org-id'];
            if (!orgId) {
                return res.status(400).json({ success: false, error: 'Missing orgId header' });
            }

            const { category, severity } = req.query;

            const db = req.app.locals.db;
            const collection = db.collection(`org_${orgId}_permission_analysis`);

            // Get latest analysis
            const cursor = await db.query(`
                FOR doc IN ${collection.name}
                SORT doc.analyzedAt DESC
                LIMIT 1
                RETURN doc
            `);
            const reports = await cursor.all();

            if (reports.length === 0) {
                return res.status(404).json({ success: false, error: 'No analysis found' });
            }

            const report = reports[0];
            let issues = [];

            // Collect all issues
            Object.values(report.categories || {}).forEach(cat => {
                issues.push(...(cat.issues || []));
            });

            // Filter by category
            if (category) {
                issues = issues.filter(i => i.category === category);
            }

            // Filter by severity
            if (severity) {
                issues = issues.filter(i => i.severity === severity);
            }

            res.json({ success: true, data: { count: issues.length, issues } });

        } catch (error) {
            console.error('❌ Get issues error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * POST /api/permission-analysis/execute
     * Execute a specific issue's execution plan
     */
    router.post('/permission-analysis/execute', async (req, res) => {
        try {
            const orgId = req.headers['x-org-id'] || req.body.orgId;
            if (!orgId) {
                return res.status(400).json({ success: false, error: 'Missing orgId' });
            }

            const { issueId, category, component } = req.body;
            if (!issueId && (!category || !component)) {
                return res.status(400).json({
                    success: false,
                    error: 'Must provide issueId or (category + component)'
                });
            }

            if (!orchestrator.salesforceService || !orchestrator.salesforceService.multiOrgService) {
                return res.status(500).json({ success: false, error: 'Salesforce service not initialized' });
            }

            const conn = await orchestrator.salesforceService.multiOrgService.getConnection(orgId);

            const context = {
                conn: conn,
                db: orchestrator.arango.db,
                redis: orchestrator.redisClient,
                orgId: orgId
            };

            // Get the issue
            const db = req.app.locals.db;
            const collection = db.collection(`org_${orgId}_permission_analysis`);

            const cursor = await db.query(`
                FOR doc IN ${collection.name}
                SORT doc.analyzedAt DESC
                LIMIT 1
                RETURN doc
            `);
            const reports = await cursor.all();

            if (reports.length === 0) {
                return res.status(404).json({ success: false, error: 'No analysis found' });
            }

            const report = reports[0];
            let targetIssue = null;

            // Find the issue
            Object.values(report.categories || {}).forEach(cat => {
                (cat.issues || []).forEach(issue => {
                    if ((category && component && issue.category === category && issue.component === component) ||
                        (issueId && issue._key === issueId)) {
                        targetIssue = issue;
                    }
                });
            });

            if (!targetIssue) {
                return res.status(404).json({ success: false, error: 'Issue not found' });
            }

            if (!targetIssue.executionPlan) {
                return res.status(400).json({ success: false, error: 'Issue has no execution plan' });
            }

            // Execute the plan
            const executionService = new PermissionExecutionService(context);
            const result = await executionService.executePlan(targetIssue.executionPlan, targetIssue);

            // Update issue status
            targetIssue.executionStatus = result.status;

            // Save updated report
            await collection.update(report._key, report);

            res.json({ success: true, data: result });

        } catch (error) {
            console.error('❌ Execute plan error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * POST /api/permission-analysis/security-audit
     * Run comprehensive security audit using HAVEN LAYER graph
     */
    router.post('/permission-analysis/security-audit', async (req, res) => {
        try {
            const orgId = req.headers['x-org-id'] || req.body.orgId;
            if (!orgId) {
                return res.status(400).json({ success: false, error: 'Missing orgId' });
            }

            if (!orchestrator.permissionSecurityAuditService) {
                return res.status(503).json({
                    success: false,
                    error: 'PermissionSecurityAuditService is not available'
                });
            }

            // Run security audit
            const auditResults = await orchestrator.permissionSecurityAuditService.runSecurityAudit(orgId);

            res.json({
                success: true,
                data: auditResults,
                message: `Security audit completed: ${auditResults.summary.totalFindings} findings`,
                timestamp: new Date().toISOString()
            });

        } catch (error) {
            console.error('❌ Security audit error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * POST /api/permission-analysis/ai-recommendations
     * Get AI-powered remediation recommendations for a specific finding
     */
    router.post('/permission-analysis/ai-recommendations', async (req, res) => {
        try {
            const orgId = req.headers['x-org-id'] || req.body.orgId;
            if (!orgId) {
                return res.status(400).json({ success: false, error: 'Missing orgId' });
            }

            const finding = req.body;
            if (!finding.component || !finding.category) {
                return res.status(400).json({
                    success: false,
                    error: 'Missing required fields: component, category'
                });
            }

            // Use PermissionSecurityAuditService to generate recommendations
            if (!orchestrator.permissionSecurityAuditService) {
                return res.status(503).json({
                    success: false,
                    error: 'PermissionSecurityAuditService is not available'
                });
            }

            // Analyze the security finding using the service
            const result = await orchestrator.permissionSecurityAuditService.analyzeSecurityFinding(
                finding,
                { orgId: orgId, userId: 'system' }
            );

            res.json({
                success: true,
                data: result,
                message: `AI-powered security recommendations generated for ${finding.component}`,
                timestamp: new Date().toISOString()
            });

        } catch (error) {
            console.error('❌ AI recommendations error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * POST /api/permission-analysis/comprehensive
     * Run COMPREHENSIVE profile security & consolidation analysis
     * Includes: Profile membership, consolidation recommendations, security audit, migration roadmap
     */
    router.post('/permission-analysis/comprehensive', async (req, res) => {
        try {
            const orgId = req.headers['x-org-id'] || req.body.orgId;
            if (!orgId) {
                return res.status(400).json({ success: false, error: 'Missing orgId' });
            }

            // FAST PATH: Read from Redis cache (ingestion already created this)
            if (orchestrator.redisClient) {
                try {
                    const cacheKey = `ps_architecture:${orgId}`;
                    const cached = await orchestrator.redisClient.get(cacheKey);

                    if (cached) {
                        const psArchitecture = JSON.parse(cached);
                        return res.json({
                            success: true,
                            data: psArchitecture,
                            message: 'Loaded from cache',
                            fromCache: true,
                            timestamp: new Date().toISOString()
                        });
                    }
                } catch (cacheError) {
                    console.warn('⚠️ Cache read failed:', cacheError.message);
                }
            }

            // SLOW PATH: Run live analysis if cache miss
            if (!orchestrator.permissionSecurityAuditService) {
                return res.status(503).json({
                    success: false,
                    error: 'No cached data and PermissionSecurityAuditService not available'
                });
            }

            const comprehensiveReport = await orchestrator.permissionSecurityAuditService.runComprehensiveAnalysis(orgId);

            res.json({
                success: true,
                data: comprehensiveReport,
                message: `Comprehensive analysis completed in ${comprehensiveReport.executionTimeMs}ms`,
                timestamp: new Date().toISOString()
            });

        } catch (error) {
            console.error('❌ Comprehensive analysis error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * GET /api/permission-analysis/summary
     * Get analysis summary stats
     */
    router.get('/permission-analysis/summary', async (req, res) => {
        try {
            const orgId = req.headers['x-org-id'];
            if (!orgId) {
                return res.status(400).json({ success: false, error: 'Missing orgId header' });
            }

            const db = req.app.locals.db;
            const collection = db.collection(`org_${orgId}_permission_analysis`);

            const cursor = await db.query(`
                FOR doc IN ${collection.name}
                SORT doc.analyzedAt DESC
                LIMIT 1
                RETURN doc
            `);
            const reports = await cursor.all();

            if (reports.length === 0) {
                return res.status(404).json({ success: false, error: 'No analysis found' });
            }

            const report = reports[0];

            res.json({
                success: true,
                data: {
                    orgId: report.orgId,
                    analyzedAt: report.analyzedAt,
                    overallScore: report.overallScore,
                    overallRiskScore: report.overallRiskScore,
                    summary: report.summary,
                    recommendations: report.recommendations
                }
            });

        } catch (error) {
            console.error('❌ Get summary error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    /**
     * GET /api/permission-analysis/phase2-context
     * Get Phase 2 analysis context from Redis cache
     * Shows Jaccard similarity, permission affinity, user clustering results
     */
    router.get('/permission-analysis/phase2-context', async (req, res) => {
        try {
            const orgId = req.headers['x-org-id'];
            if (!orgId) {
                return res.status(400).json({ success: false, error: 'Missing orgId header' });
            }

            if (!orchestrator.redisClient) {
                return res.status(503).json({ success: false, error: 'Redis not available' });
            }

            const cacheKey = `audit:${orgId}:context`;
            const cached = await orchestrator.redisClient.get(cacheKey);

            if (!cached) {
                return res.status(404).json({
                    success: false,
                    error: 'Phase 2 analysis not available. Run ingestion first.'
                });
            }

            const data = JSON.parse(cached);

            res.json({
                success: true,
                data: data,
                cached: true,
                cacheAge: data.analysisTimestamp ?
                    Math.floor((Date.now() - new Date(data.analysisTimestamp).getTime()) / 1000) :
                    null,
                timestamp: new Date().toISOString()
            });

        } catch (error) {
            console.error('❌ Get Phase 2 context error:', error);
            res.status(500).json({ success: false, error: error.message });
        }
    });

    return router;
}
