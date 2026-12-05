/**
 * Change Tracking API Routes
 *
 * Endpoints for metadata change detection and nightly pipeline
 */

import express from 'express';

export default function changeTrackingRoutes(orchestrator, eventSystem) {
  const router = express.Router();

  /**
   * GET /api/change-tracking/recent
   * Get recent metadata changes
   */
  router.get('/recent', async (req, res) => {
    try {
      const orgId = req.headers['x-org-id'] || req.query.orgId;
      const hours = parseInt(req.query.hours) || 24;

      if (!orgId) {
        return res.status(400).json({ success: false, error: 'orgId required' });
      }

      const changes = await orchestrator.diffEngineService.getRecentChanges(orgId, hours);

      res.json({
        success: true,
        data: {
          orgId,
          hoursAgo: hours,
          count: changes.length,
          changes
        }
      });
    } catch (error) {
      console.error('Error getting recent changes:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  /**
   * POST /api/change-tracking/run-diff
   * Manually trigger the diff engine for an org
   */
  router.post('/run-diff', async (req, res) => {
    try {
      const orgId = req.headers['x-org-id'] || req.body.orgId;

      if (!orgId) {
        return res.status(400).json({ success: false, error: 'orgId required' });
      }

      console.log(`[change-tracking] Running diff for org ${orgId}`);

      // Run the diff engine
      const diffResult = await orchestrator.diffEngineService.runScheduledDiff();

      res.json({
        success: true,
        data: diffResult
      });
    } catch (error) {
      console.error('Error running diff:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  /**
   * POST /api/change-tracking/run-pipeline
   * Run the full nightly pipeline (diff + blast radius + suggestions)
   */
  router.post('/run-pipeline', async (req, res) => {
    try {
      const orgId = req.headers['x-org-id'] || req.body.orgId;

      if (!orgId) {
        return res.status(400).json({ success: false, error: 'orgId required' });
      }

      console.log(`[change-tracking] Running full pipeline for org ${orgId}`);
      const results = { steps: [] };

      // Step 1: Diff Engine
      try {
        const diffResult = await orchestrator.diffEngineService.runScheduledDiff();
        results.steps.push({ step: 'diff', success: true, data: diffResult });
      } catch (e) {
        results.steps.push({ step: 'diff', success: false, error: e.message });
      }

      // Step 2: Blast Radius
      try {
        const blastResult = await orchestrator.blastRadiusAnalyzerService.runScheduledBlastRadius();
        results.steps.push({ step: 'blastRadius', success: true, data: blastResult });
      } catch (e) {
        results.steps.push({ step: 'blastRadius', success: false, error: e.message });
      }

      // Step 3: Suggestions
      try {
        const suggestionsResult = await orchestrator.suggestionEngineService.runScheduledSuggestions();
        results.steps.push({ step: 'suggestions', success: true, data: suggestionsResult });
      } catch (e) {
        results.steps.push({ step: 'suggestions', success: false, error: e.message });
      }

      // Step 4: Git Snapshot (CRITICAL for long-term drift analysis)
      try {
        if (orchestrator.metadataImageRendererService) {
          const snapshotResult = await orchestrator.metadataImageRendererService.runScheduledSnapshot();
          results.steps.push({ step: 'gitSnapshot', success: true, data: snapshotResult });
          console.log(`[change-tracking] Git snapshot: ${snapshotResult.totalFilesWritten} files written`);
        } else {
          results.steps.push({ step: 'gitSnapshot', success: false, error: 'MetadataImageRendererService not initialized' });
        }
      } catch (e) {
        results.steps.push({ step: 'gitSnapshot', success: false, error: e.message });
      }

      res.json({
        success: true,
        data: results
      });
    } catch (error) {
      console.error('Error running pipeline:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  /**
   * DELETE /api/change-tracking/clear-bad-records
   * Clear MetadataChange records with null metadataType/objectName
   */
  router.delete('/clear-bad-records', async (req, res) => {
    try {
      const orgId = req.headers['x-org-id'] || req.query.orgId;
      const db = orchestrator.db;

      if (!orgId) {
        return res.status(400).json({ success: false, error: 'orgId required' });
      }

      const deleteResult = await db.query(`
        FOR c IN MetadataChange
          FILTER c.orgId == @orgId
          AND (c.metadataType == null OR c.objectName == null)
          REMOVE c IN MetadataChange
          RETURN OLD._key
      `, { orgId });

      const deleted = await deleteResult.all();

      res.json({
        success: true,
        data: {
          orgId,
          deletedCount: deleted.length
        }
      });
    } catch (error) {
      console.error('Error clearing bad records:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  /**
   * GET /api/change-tracking/schedule-status
   * Get the status of scheduled nightly pipeline processes
   */
  router.get('/schedule-status', async (req, res) => {
    try {
      if (!orchestrator.backgroundServiceManager) {
        return res.json({
          success: true,
          data: {
            message: 'BackgroundServiceManager not initialized',
            processes: []
          }
        });
      }

      const status = orchestrator.backgroundServiceManager.getStatus();

      // Filter to just the nightly pipeline processes
      const nightlyProcesses = status.processes.filter(p =>
        p.name.includes('nightly') || p.name.includes('diff') || p.name.includes('blast')
      );

      res.json({
        success: true,
        data: {
          isRunning: status.isRunning,
          totalProcesses: status.registeredProcesses,
          activeProcesses: status.activeProcesses,
          nightlyPipeline: nightlyProcesses,
          allProcesses: status.processes
        }
      });
    } catch (error) {
      console.error('Error getting schedule status:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  /**
   * POST /api/change-tracking/enable-process
   * Re-enable a disabled background process
   */
  router.post('/enable-process', async (req, res) => {
    try {
      const { processName } = req.body;

      if (!orchestrator.backgroundServiceManager) {
        return res.status(500).json({
          success: false,
          error: 'BackgroundServiceManager not initialized'
        });
      }

      if (!processName) {
        return res.status(400).json({ success: false, error: 'processName required' });
      }

      const result = orchestrator.backgroundServiceManager.enableProcess(processName);
      res.json(result);
    } catch (error) {
      console.error('Error enabling process:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  /**
   * POST /api/change-tracking/enable-all-processes
   * Re-enable all disabled background processes
   */
  router.post('/enable-all-processes', async (req, res) => {
    try {
      if (!orchestrator.backgroundServiceManager) {
        return res.status(500).json({
          success: false,
          error: 'BackgroundServiceManager not initialized'
        });
      }

      const result = orchestrator.backgroundServiceManager.enableAllProcesses();
      res.json(result);
    } catch (error) {
      console.error('Error enabling processes:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  /**
   * POST /api/change-tracking/trigger-process
   * Manually trigger a background process to run immediately
   */
  router.post('/trigger-process', async (req, res) => {
    try {
      const { processName } = req.body;

      if (!orchestrator.backgroundServiceManager) {
        return res.status(500).json({
          success: false,
          error: 'BackgroundServiceManager not initialized'
        });
      }

      if (!processName) {
        return res.status(400).json({ success: false, error: 'processName required' });
      }

      const result = await orchestrator.backgroundServiceManager.triggerProcess(processName);
      res.json(result);
    } catch (error) {
      console.error('Error triggering process:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  /**
   * POST /api/change-tracking/git-snapshot
   * Manually trigger Git snapshot for an org
   * CRITICAL: Writes metadata to Git for long-term drift analysis and blast radius
   */
  router.post('/git-snapshot', async (req, res) => {
    try {
      const orgId = req.headers['x-org-id'] || req.body.orgId;

      if (!orgId) {
        return res.status(400).json({ success: false, error: 'orgId required' });
      }

      if (!orchestrator.metadataImageRendererService) {
        return res.status(500).json({
          success: false,
          error: 'MetadataImageRendererService not initialized'
        });
      }

      console.log(`[change-tracking] Running Git snapshot for org ${orgId}`);

      const today = new Date().toISOString().split('T')[0];
      const result = await orchestrator.metadataImageRendererService.renderNightlySnapshot(
        orgId,
        today,
        { createTag: true, push: true }
      );

      res.json({
        success: true,
        data: {
          orgId,
          snapshotDate: today,
          filesWritten: result.filesWritten,
          commitHash: result.commitHash,
          tag: result.tag,
          duration: result.duration,
          gitRepoPath: orchestrator.metadataImageRendererService.gitRepoPath
        }
      });
    } catch (error) {
      console.error('Error running Git snapshot:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  /**
   * GET /api/change-tracking/git-snapshots
   * List available Git snapshots for an org
   */
  router.get('/git-snapshots', async (req, res) => {
    try {
      const orgId = req.headers['x-org-id'] || req.query.orgId;

      if (!orchestrator.metadataImageRendererService) {
        return res.status(500).json({
          success: false,
          error: 'MetadataImageRendererService not initialized'
        });
      }

      const snapshots = await orchestrator.metadataImageRendererService.listSnapshots(orgId);

      res.json({
        success: true,
        data: {
          orgId: orgId || 'all',
          count: snapshots.length,
          snapshots,
          gitRepoPath: orchestrator.metadataImageRendererService.gitRepoPath
        }
      });
    } catch (error) {
      console.error('Error listing Git snapshots:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  /**
   * POST /api/change-tracking/reset-baseline
   * Clear ALL change history and establish fresh baseline (no changes tracked)
   * Use this to start fresh without garbage "Added" or "Removed" entries
   */
  router.post('/reset-baseline', async (req, res) => {
    try {
      const orgId = req.headers['x-org-id'] || req.body.orgId;
      const db = orchestrator.db;

      if (!orgId) {
        return res.status(400).json({ success: false, error: 'orgId required' });
      }

      console.log(`[change-tracking] Resetting baseline for org ${orgId}`);
      const results = { deletedChanges: 0, deletedSnapshots: 0, baselineCreated: false };

      // Step 1: Delete ALL MetadataChange records for this org
      try {
        const deleteChanges = await db.query(`
          FOR c IN MetadataChange
            FILTER c.orgId == @orgId
            REMOVE c IN MetadataChange
            RETURN OLD._key
        `, { orgId });
        const deleted = await deleteChanges.all();
        results.deletedChanges = deleted.length;
        console.log(`  Deleted ${deleted.length} MetadataChange records`);
      } catch (e) {
        console.log('  Error deleting changes:', e.message);
      }

      // Step 2: Delete ALL MetadataSnapshot records for this org
      try {
        const deleteSnapshots = await db.query(`
          FOR s IN MetadataSnapshot
            FILTER s.orgId == @orgId
            REMOVE s IN MetadataSnapshot
            RETURN OLD._key
        `, { orgId });
        const deleted = await deleteSnapshots.all();
        results.deletedSnapshots = deleted.length;
        console.log(`  Deleted ${deleted.length} MetadataSnapshot records`);
      } catch (e) {
        console.log('  Error deleting snapshots:', e.message);
      }

      // Step 3: Create fresh baseline snapshot for today
      try {
        const today = new Date().toISOString().split('T')[0];
        const snapshotCollection = db.collection('MetadataSnapshot');
        await snapshotCollection.save({
          orgId,
          date: today,
          createdAt: new Date().toISOString(),
          isBaseline: true,
          note: 'Fresh baseline - no previous changes tracked'
        });
        results.baselineCreated = true;
        results.baselineDate = today;
        console.log(`  Created baseline snapshot for ${today}`);
      } catch (e) {
        console.log('  Error creating baseline:', e.message);
      }

      res.json({
        success: true,
        data: {
          orgId,
          ...results,
          message: 'Baseline reset complete. Future pipeline runs will only track actual changes from today forward.'
        }
      });
    } catch (error) {
      console.error('Error resetting baseline:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  /**
   * POST /api/change-tracking/reset-schedule
   * Reset the next run time to run immediately on next check
   */
  router.post('/reset-schedule', async (req, res) => {
    try {
      const processName = req.body.processName || 'nightly_diff_detection';

      if (!orchestrator.backgroundServiceManager) {
        return res.status(400).json({
          success: false,
          error: 'BackgroundServiceManager not initialized'
        });
      }

      const process = orchestrator.backgroundServiceManager.registeredProcesses.get(processName);
      if (!process) {
        return res.status(404).json({
          success: false,
          error: `Process ${processName} not found`
        });
      }

      // Set next run to now so it runs on next scheduler check
      process.nextRun = new Date().toISOString();
      process.enabled = true;

      res.json({
        success: true,
        data: {
          processName,
          nextRun: process.nextRun,
          message: 'Process will run on next scheduler check (within 30 seconds)'
        }
      });
    } catch (error) {
      console.error('Error resetting schedule:', error);
      res.status(500).json({ success: false, error: error.message });
    }
  });

  return router;
}
