// src/api/routes/compliance.js - Compliance Field Analysis Routes
import { Router } from 'express';
import { Logger } from '../../utils/logger.js';
import { ValidationError } from '../../utils/errors.js';
import { createEndpointRateLimit, orgPermissions, orgLimits, asyncHandler } from '../middleware/index.js';

export default function complianceRoutes(orchestrator, eventSystem) {
  const router = Router();
  const logger = new Logger('ComplianceRoutes');

  // Note: Compliance field analysis uses heuristics + metadata from Haven Layer
  // Supports HIPAA, PCI DSS, GDPR, CCPA, FERPA, COPPA, GLBA regulations

  // =============================================================================
  // COMPLIANCE FIELD ANALYSIS
  // =============================================================================

  /**
   * Analyze organization fields for compliance risk
   * POST /api/compliance/analyze
   *
   * Body: {
   *   industry: 'Healthcare' | 'FinancialServices' | 'Education' | 'Retail' | 'SaaS',
   *   regions: ['US', 'EU', 'UK', 'CA', 'BR'],
   *   pci_scope: boolean,
   *   phi_scope: boolean,
   *   student_scope: boolean,
   *   child_data: boolean,
   *   shield_available: boolean,
   *   min_confidence: number (0-1)
   * }
   */
  router.post('/compliance/analyze',
    createEndpointRateLimit('compliance_analyze', { max: 5, windowMs: 300000 }), // 5 per 5 min
    asyncHandler(async (req, res) => {
      const policyProfile = {
        industry: req.body.industry || 'SaaS',
        regions: req.body.regions || ['US'],
        pci_scope: req.body.pci_scope || false,
        phi_scope: req.body.phi_scope || false,
        student_scope: req.body.student_scope || false,
        child_data: req.body.child_data || false,
        shield_available: req.body.shield_available !== false,
        min_confidence: req.body.min_confidence || 0.4
      };

      if (!orchestrator.complianceFieldAnalysisService) {
        throw new ValidationError('ComplianceFieldAnalysisService is not available. Service may not be initialized.');
      }

      logger.info(`[ComplianceAPI] Starting compliance analysis for org ${req.orgId} with profile:`, policyProfile);

      const result = await orchestrator.complianceFieldAnalysisService.analyzeOrgCompliance(
        req.orgId,
        policyProfile
      );

      res.json({
        success: true,
        data: result,
        message: `Compliance analysis completed. Found ${result.findings.length} fields with compliance concerns.`,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get compliance summary (fast, minimal analysis)
   * GET /api/compliance/summary
   * Query params: ?industry=Healthcare&regions=US,EU
   */
  router.get('/compliance/summary',
    createEndpointRateLimit('compliance_summary', { max: 20, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      if (!orchestrator.complianceFieldAnalysisService) {
        throw new ValidationError('ComplianceFieldAnalysisService is not available');
      }

      const policyProfile = {
        industry: req.query.industry || 'SaaS',
        regions: req.query.regions ? req.query.regions.split(',') : ['US'],
        pci_scope: req.query.pci_scope === 'true',
        phi_scope: req.query.phi_scope === 'true',
        min_confidence: 0.6  // Higher threshold for summary
      };

      const result = await orchestrator.complianceFieldAnalysisService.analyzeOrgCompliance(
        req.orgId,
        policyProfile
      );

      // Return only summary, not full findings
      res.json({
        success: true,
        data: {
          summary: result.summary,
          profile: result.profile,
          durationMs: result.durationMs
        },
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get compliance details for a specific field
   * GET /api/compliance/field/:objectName/:fieldName
   *
   * Example: /api/compliance/field/Contact/SSN__c
   */
  router.get('/compliance/field/:objectName/:fieldName',
    createEndpointRateLimit('compliance_field', { max: 50, windowMs: 60000 }),
    asyncHandler(async (req, res) => {
      const { objectName, fieldName } = req.params;

      if (!orchestrator.complianceFieldAnalysisService) {
        throw new ValidationError('ComplianceFieldAnalysisService is not available');
      }

      const policyProfile = {
        industry: req.query.industry || 'SaaS',
        regions: req.query.regions ? req.query.regions.split(',') : ['US'],
        min_confidence: 0.0  // Include all for single field analysis
      };

      const result = await orchestrator.complianceFieldAnalysisService.analyzeOrgCompliance(
        req.orgId,
        policyProfile
      );

      // Find the specific field
      const fieldFinding = result.findings.find(f =>
        f.object === objectName && f.apiName === fieldName
      );

      if (!fieldFinding) {
        return res.status(404).json({
          success: false,
          error: `Field ${objectName}.${fieldName} not found in compliance analysis`,
          timestamp: new Date().toISOString()
        });
      }

      res.json({
        success: true,
        data: fieldFinding,
        timestamp: new Date().toISOString()
      });
    })
  );

  /**
   * Get available industry profiles and regulations
   * GET /api/compliance/profiles
   */
  router.get('/compliance/profiles',
    asyncHandler(async (req, res) => {
      res.json({
        success: true,
        data: {
          industries: [
            {
              id: 'Healthcare',
              name: 'Healthcare',
              regulations: ['HIPAA', '42CFR2', 'GDPR'],
              description: 'For organizations handling Protected Health Information (PHI)'
            },
            {
              id: 'FinancialServices',
              name: 'Financial Services',
              regulations: ['PCI DSS', 'GLBA', 'CCPA'],
              description: 'For organizations handling payment cards and financial data'
            },
            {
              id: 'Education',
              name: 'Education',
              regulations: ['FERPA', 'COPPA', 'CCPA'],
              description: 'For organizations handling student education records'
            },
            {
              id: 'Retail',
              name: 'Retail / E-commerce',
              regulations: ['PCI DSS', 'CCPA', 'GDPR'],
              description: 'For organizations handling consumer payment and order data'
            },
            {
              id: 'SaaS',
              name: 'SaaS / Consumer App',
              regulations: ['GDPR', 'CCPA', 'SOC2'],
              description: 'General SaaS applications handling user data'
            }
          ],
          regions: [
            { code: 'US', name: 'United States', regulations: ['CCPA', 'HIPAA', 'GLBA'] },
            { code: 'EU', name: 'European Union', regulations: ['GDPR'] },
            { code: 'UK', name: 'United Kingdom', regulations: ['UK GDPR', 'DPA'] },
            { code: 'CA', name: 'Canada', regulations: ['PIPEDA'] },
            { code: 'BR', name: 'Brazil', regulations: ['LGPD'] }
          ],
          regulations: {
            'HIPAA': 'Health Insurance Portability and Accountability Act - US healthcare data privacy',
            'PCI DSS': 'Payment Card Industry Data Security Standard - credit card security',
            'GDPR': 'General Data Protection Regulation - EU personal data protection',
            'CCPA': 'California Consumer Privacy Act - California privacy rights',
            'FERPA': 'Family Educational Rights and Privacy Act - student education records',
            'COPPA': 'Children\'s Online Privacy Protection Act - children under 13',
            'GLBA': 'Gramm-Leach-Bliley Act - financial institution privacy',
            'LGPD': 'Lei Geral de Proteção de Dados - Brazilian data protection',
            'PIPEDA': 'Personal Information Protection and Electronic Documents Act - Canadian privacy'
          }
        },
        timestamp: new Date().toISOString()
      });
    })
  );

  // =============================================================================
  // COMPLIANCE REMEDIATION
  // =============================================================================

  /**
   * Generate remediation plan for high-risk fields
   * POST /api/compliance/remediation-plan
   *
   * Body: {
   *   findings: [...], // From analyze endpoint
   *   priority_threshold: 'high' | 'medium' | 'low'
   * }
   */
  router.post('/compliance/remediation-plan',
    createEndpointRateLimit('compliance_remediation', { max: 10, windowMs: 300000 }),
    asyncHandler(async (req, res) => {
      const { findings, priority_threshold = 'medium' } = req.body;

      if (!findings || !Array.isArray(findings)) {
        throw new ValidationError('findings array is required');
      }

      // Filter findings by priority threshold
      const priorities = { high: 3, medium: 2, low: 1 };
      const minPriority = priorities[priority_threshold] || 2;

      const remediationPlan = {
        total_findings: findings.length,
        priority_threshold,
        actions_by_priority: { high: [], medium: [], low: [] },
        quick_wins: [],
        high_impact: []
      };

      // Organize remediation actions
      for (const finding of findings) {
        if (!finding.remediation_actions) continue;

        for (const action of finding.remediation_actions) {
          const item = {
            object: finding.object,
            field: finding.apiName,
            label: finding.label,
            action: action.action,
            detail: action.detail,
            rationale: action.rationale,
            confidence: finding.confidence,
            exposure: finding.exposure_score
          };

          // Add to priority bucket
          remediationPlan.actions_by_priority[action.priority]?.push(item);

          // Quick wins: low effort, high impact
          if (action.priority === 'high' && finding.confidence > 0.8) {
            remediationPlan.quick_wins.push(item);
          }

          // High impact: critical fields
          if (finding.confidence > 0.7 && finding.exposure_score > 70) {
            remediationPlan.high_impact.push(item);
          }
        }
      }

      res.json({
        success: true,
        data: remediationPlan,
        message: `Generated remediation plan with ${remediationPlan.actions_by_priority.high.length} high-priority actions`,
        timestamp: new Date().toISOString()
      });
    })
  );

  return router;
}
