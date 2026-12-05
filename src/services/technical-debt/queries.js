// src/services/technical-debt/queries.js
/**
 * Private database queries for Technical Debt
 * Handles which database to use and query execution
 */

/**
 * Get the correct database for technical debt cached data
 * Uses org registry db (servient) where technical_debt_items lives
 */
export function getDatabase(orchestrator) {
  return orchestrator?.arango?.db;
}

/**
 * Get cached technical debt summary from ArangoDB
 * @param {object} orchestrator - The orchestrator instance
 * @param {string} orgId - Organization ID
 * @returns {Promise<object>} Cached summary with debtCategories
 */
export async function getCachedSummary(orchestrator, orgId) {
  const db = getDatabase(orchestrator);
  if (!db) {
    throw new Error('Database not available');
  }

  // Query items grouped by category
  const query = `
    FOR item IN technical_debt_items
      FILTER item.orgId == @orgId
      COLLECT category = item.category INTO items
      RETURN {
        category,
        issues: items[*].item
      }
  `;

  const cursor = await db.query(query, { orgId });
  const categoryData = await cursor.all();

  // Get latest snapshot for overall score
  const snapshotQuery = `
    FOR snapshot IN technical_debt_history
      FILTER snapshot.orgId == @orgId
      SORT snapshot.snapshotDate DESC
      LIMIT 1
      RETURN snapshot
  `;

  const snapshotCursor = await db.query(snapshotQuery, { orgId });
  const snapshots = await snapshotCursor.all();
  const latestSnapshot = snapshots[0];

  // Build response
  const debtCategories = {};
  for (const cat of categoryData) {
    debtCategories[cat.category] = {
      issues: cat.issues
    };
  }

  return {
    orgId,
    analyzedAt: latestSnapshot?.snapshotDate || new Date().toISOString(),
    overallScore: latestSnapshot?.overallScore || 0,
    debtCategories
  };
}

/**
 * Check if cached data exists and is fresh
 * @param {object} orchestrator - The orchestrator instance
 * @param {string} orgId - Organization ID
 * @param {number} maxAgeHours - Maximum age in hours (default 24)
 * @returns {Promise<boolean>} True if cache is valid
 */
export async function isCacheValid(orchestrator, orgId, maxAgeHours = 24) {
  const db = getDatabase(orchestrator);
  if (!db) return false;

  try {
    const query = `
      FOR item IN technical_debt_items
        FILTER item.orgId == @orgId
        LIMIT 1
        RETURN item.analyzedAt
    `;
    const cursor = await db.query(query, { orgId });
    const results = await cursor.all();

    if (results.length === 0) return false;

    const analyzedAt = new Date(results[0]);
    const ageHours = (Date.now() - analyzedAt.getTime()) / (1000 * 60 * 60);
    return ageHours < maxAgeHours;
  } catch {
    return false;
  }
}
