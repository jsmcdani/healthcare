/**
 * Healthcare Analytics API Routes
 * Population health, clinical decision support, and reporting
 */

import express from 'express';
import { CosmosGraphService } from '../../database/CosmosGraphService.js';
import { HealthcareQueries } from '../../healthcare/analytics/HealthcareQueries.js';
import { Logger } from '../../utils/logger.js';

const router = express.Router();
const logger = new Logger('AnalyticsAPI');

let graphService = null;
let queries = null;

async function ensureInitialized() {
  if (!graphService) {
    graphService = new CosmosGraphService();
    await graphService.initialize();
    queries = new HealthcareQueries(graphService);
    logger.info('Analytics service initialized');
  }
  return queries;
}

// ============================================
// GRAPH STATISTICS
// ============================================

/**
 * GET /api/analytics/stats
 * Get overall graph statistics
 */
router.get('/stats', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const stats = await q.getGraphStats();
    res.json(stats);
  } catch (error) {
    logger.error('Failed to get stats:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// POPULATION HEALTH
// ============================================

/**
 * GET /api/analytics/disease-prevalence
 * Get disease prevalence statistics
 */
router.get('/disease-prevalence', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const result = await q.getDiseasePrevalence();
    res.json({
      data: result[0] || {},
      count: Object.keys(result[0] || {}).length
    });
  } catch (error) {
    logger.error('Failed to get disease prevalence:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/analytics/medication-utilization
 * Get medication utilization statistics
 */
router.get('/medication-utilization', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const result = await q.getMedicationUtilization();
    res.json({
      data: result[0] || {},
      count: Object.keys(result[0] || {}).length
    });
  } catch (error) {
    logger.error('Failed to get medication utilization:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/analytics/multi-morbid
 * Get patients with multiple chronic conditions
 */
router.get('/multi-morbid', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const minConditions = parseInt(req.query.min) || 3;
    const patients = await q.getMultiMorbidPatients(minConditions);
    res.json({
      count: patients.length,
      patients
    });
  } catch (error) {
    logger.error('Failed to get multi-morbid patients:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/analytics/care-gaps
 * Find patients overdue for care
 */
router.get('/care-gaps', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const months = parseInt(req.query.months) || 12;
    const patients = await q.findCareGaps(months);
    res.json({
      threshold: `${months} months`,
      count: patients.length,
      patients
    });
  } catch (error) {
    logger.error('Failed to get care gaps:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/analytics/diabetics-missing-a1c
 * Find diabetic patients without recent A1c
 */
router.get('/diabetics-missing-a1c', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const months = parseInt(req.query.months) || 6;
    const patients = await q.findDiabeticsMissingA1c(months);
    res.json({
      threshold: `${months} months`,
      count: patients.length,
      patients
    });
  } catch (error) {
    logger.error('Failed to get diabetics missing A1c:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// CLINICAL DECISION SUPPORT
// ============================================

/**
 * GET /api/analytics/critical-labs
 * Get recent critical lab results
 */
router.get('/critical-labs', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const results = await q.getCriticalLabResults();
    res.json({
      count: results.length,
      results
    });
  } catch (error) {
    logger.error('Failed to get critical labs:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/analytics/uncontrolled-diabetics
 * Find patients with uncontrolled diabetes
 */
router.get('/uncontrolled-diabetics', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const patients = await q.findUncontrolledDiabetics();
    res.json({
      count: patients.length,
      patients
    });
  } catch (error) {
    logger.error('Failed to get uncontrolled diabetics:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * POST /api/analytics/drug-allergy-check
 * Check for drug-allergy interactions
 */
router.post('/drug-allergy-check', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const { patientId, medication } = req.body;

    if (!patientId || !medication) {
      return res.status(400).json({ error: 'patientId and medication required' });
    }

    const result = await q.checkDrugAllergyInteractions(patientId, medication);
    res.json(result);
  } catch (error) {
    logger.error('Failed to check drug-allergy:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// PATIENT QUERIES
// ============================================

/**
 * GET /api/analytics/patient/:patientId/summary
 * Get comprehensive patient summary
 */
router.get('/patient/:patientId/summary', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const summary = await q.getPatientSummary(req.params.patientId);
    res.json(summary);
  } catch (error) {
    logger.error('Failed to get patient summary:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/analytics/patients/by-diagnosis/:icdCode
 * Find patients by diagnosis code
 */
router.get('/patients/by-diagnosis/:icdCode', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const status = req.query.status || 'active';
    const patients = await q.findPatientsByDiagnosis(req.params.icdCode, status);
    res.json({
      icdCode: req.params.icdCode,
      status,
      count: patients.length,
      patients
    });
  } catch (error) {
    logger.error('Failed to find patients by diagnosis:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/analytics/patients/by-medication/:medicationName
 * Find patients by medication
 */
router.get('/patients/by-medication/:medicationName', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const patients = await q.findPatientsByMedication(req.params.medicationName);
    res.json({
      medication: req.params.medicationName,
      count: patients.length,
      patients
    });
  } catch (error) {
    logger.error('Failed to find patients by medication:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// PROVIDER ANALYTICS
// ============================================

/**
 * GET /api/analytics/providers/panels
 * Get provider panel statistics
 */
router.get('/providers/panels', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const providers = await q.getProviderPanelStats();
    res.json({
      count: providers.length,
      providers
    });
  } catch (error) {
    logger.error('Failed to get provider panels:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/analytics/providers/encounter-volume
 * Get encounter volume by provider
 */
router.get('/providers/encounter-volume', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const startDate = req.query.start || '2024-01-01';
    const endDate = req.query.end || '2024-12-31';
    const volume = await q.getProviderEncounterVolume(startDate, endDate);
    res.json({
      dateRange: { start: startDate, end: endDate },
      data: volume[0] || {}
    });
  } catch (error) {
    logger.error('Failed to get provider volume:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// TEMPORAL ANALYTICS
// ============================================

/**
 * GET /api/analytics/trends/encounters/:year
 * Get encounter trends by month for a year
 */
router.get('/trends/encounters/:year', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const year = parseInt(req.params.year);
    const trends = await q.getEncounterTrends(year);
    res.json({
      year,
      data: trends[0] || {}
    });
  } catch (error) {
    logger.error('Failed to get encounter trends:', error);
    res.status(500).json({ error: error.message });
  }
});

/**
 * GET /api/analytics/trends/visit-frequency/:year
 * Get visit frequency distribution for a year
 */
router.get('/trends/visit-frequency/:year', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const year = parseInt(req.params.year);
    const distribution = await q.getVisitFrequencyDistribution(year);
    res.json({
      year,
      data: distribution[0] || {}
    });
  } catch (error) {
    logger.error('Failed to get visit frequency:', error);
    res.status(500).json({ error: error.message });
  }
});

// ============================================
// CUSTOM QUERIES
// ============================================

/**
 * POST /api/analytics/query
 * Execute a custom Gremlin query (admin only)
 */
router.post('/query', async (req, res) => {
  try {
    const q = await ensureInitialized();
    const { query } = req.body;

    if (!query) {
      return res.status(400).json({ error: 'Query required' });
    }

    // Basic security check - prevent destructive operations
    const lowerQuery = query.toLowerCase();
    if (lowerQuery.includes('drop') || lowerQuery.includes('remove') || lowerQuery.includes('delete')) {
      return res.status(403).json({ error: 'Destructive queries not allowed' });
    }

    const results = await graphService.client.query(query);
    res.json({
      count: results.length,
      results
    });
  } catch (error) {
    logger.error('Custom query failed:', error);
    res.status(500).json({ error: error.message });
  }
});

export default router;
