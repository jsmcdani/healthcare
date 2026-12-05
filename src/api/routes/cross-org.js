/**
 * Cross-Org API Routes
 *
 * Endpoints for multi-org comparison and cross-org analysis.
 *
 * Routes:
 * - POST /api/cross-org/compare - Compare orgs using specified intent
 * - GET /api/cross-org/patterns - Get cached cross-org patterns for a customer
 */
import { Router } from 'express';

/**
 * Helper to wrap async route handlers
 */
const asyncHandler = (fn) => (req, res, next) => {
    Promise.resolve(fn(req, res, next)).catch(next);
};

export default function crossOrgRoutes(orchestrator) {
    const router = Router();

    // Initialize CrossOrgIndexCache on first use (lazy initialization)
    let crossOrgCacheInstance = null;
    async function getCrossOrgCache() {
        if (crossOrgCacheInstance) return crossOrgCacheInstance;

        // Try orchestrator's cache first
        if (orchestrator.crossOrgIndexCache) {
            crossOrgCacheInstance = orchestrator.crossOrgIndexCache;
            return crossOrgCacheInstance;
        }

        // Create new instance
        try {
            const { CrossOrgIndexCache } = await import('../../services/CrossOrgIndexCache.js');
            crossOrgCacheInstance = new CrossOrgIndexCache(orchestrator);
            await crossOrgCacheInstance.initialize();
            console.log('CrossOrgIndexCache initialized on-demand for cross-org routes');
        } catch (error) {
            console.warn('Could not initialize CrossOrgIndexCache:', error.message);
        }

        return crossOrgCacheInstance;
    }

    /**
     * POST /api/cross-org/compare
     *
     * Compare two or more orgs using a cross-org intent.
     */
    router.post('/compare', asyncHandler(async (req, res) => {
        const { orgIds, intentType, mode = 'homogeneous' } = req.body;

        console.log(`[Cross-org] POST /compare - intentType: ${intentType}, orgIds: ${orgIds?.join(', ')}`);

        if (!orgIds || !Array.isArray(orgIds) || orgIds.length < 2) {
            return res.status(400).json({
                success: false,
                error: 'At least 2 org IDs required for comparison'
            });
        }

        if (!intentType) {
            return res.status(400).json({
                success: false,
                error: 'intentType is required'
            });
        }

        try {
            // Get org details for display names
            const orgRegistry = orchestrator.orgRegistry;
            const orgDetails = {};

            for (const orgId of orgIds) {
                try {
                    const org = await orgRegistry?.getOrgInfo(orgId);
                    orgDetails[orgId] = {
                        id: orgId,
                        name: org?.name || orgId,
                        type: org?.type || 'Unknown'
                    };
                } catch (e) {
                    orgDetails[orgId] = {
                        id: orgId,
                        name: orgId,
                        type: 'Unknown'
                    };
                }
            }

            const orgA = orgDetails[orgIds[0]];
            const orgB = orgDetails[orgIds[1]];

            // Determine customerId from orgs (use customer from first org)
            let customerId = null;
            try {
                const orgInfo = await orgRegistry?.getOrgInfo(orgIds[0]);
                customerId = orgInfo?.customerName || null;
                console.log(`Cross-org compare: customerId=${customerId}, orgs=[${orgIds.join(', ')}]`);
            } catch (e) {
                console.warn('Could not determine customerId:', e.message);
            }

            // Build comparison based on intent type
            let diffData;

            switch (intentType) {
                case 'xorg:schema':
                    console.log(`[Cross-org] Running SCHEMA comparison for ${customerId}`);
                    diffData = await compareSchema(orgIds, orgA, orgB, customerId);
                    console.log(`[Cross-org] Schema returned ${diffData?.items?.length || 0} items`);
                    break;
                case 'xorg:automation':
                    console.log(`[Cross-org] Running AUTOMATION comparison for ${customerId}`);
                    diffData = await compareAutomation(orgIds, orgA, orgB, customerId);
                    console.log(`[Cross-org] Automation returned ${diffData?.items?.length || 0} items`);
                    break;
                case 'xorg:permissions':
                    console.log(`[Cross-org] Running PERMISSIONS comparison for ${customerId}`);
                    diffData = await comparePermissions(orgIds, orgA, orgB, customerId);
                    console.log(`[Cross-org] Permissions returned ${diffData?.items?.length || 0} items`);
                    break;
                case 'xorg:code':
                    console.log(`[Cross-org] Running CODE comparison for ${customerId}`);
                    diffData = await compareCode(orgIds, orgA, orgB, customerId);
                    console.log(`[Cross-org] Code returned ${diffData?.items?.length || 0} items`);
                    break;
                case 'xorg:full':
                    console.log(`[Cross-org] Running FULL comparison for ${customerId}`);
                    diffData = await compareAll(orgIds, orgA, orgB, customerId);
                    console.log(`[Cross-org] Full returned ${diffData?.items?.length || 0} items`);
                    break;
                default:
                    return res.status(400).json({
                        success: false,
                        error: `Unknown intent type: ${intentType}`
                    });
            }

            res.json({
                success: true,
                data: diffData
            });

        } catch (error) {
            console.error('Cross-org comparison failed:', error);
            res.status(500).json({
                success: false,
                error: error.message || 'Comparison failed'
            });
        }
    }));

    /**
     * GET /api/cross-org/patterns
     *
     * Get cached cross-org patterns for a customer.
     */
    router.get('/patterns', asyncHandler(async (req, res) => {
        const { customerId } = req.query;

        if (!customerId) {
            return res.status(400).json({
                success: false,
                error: 'customerId is required'
            });
        }

        try {
            const crossOrgCache = await getCrossOrgCache();

            if (!crossOrgCache) {
                return res.json({
                    success: true,
                    data: { objectIndex: null, patterns: null, note: 'Cache not available' }
                });
            }

            const [objectIndex, patterns] = await Promise.all([
                crossOrgCache.getObjectIndex(customerId),
                crossOrgCache.getPatterns(customerId)
            ]);

            console.log(`Cross-org patterns for ${customerId}:`, {
                hasObjectIndex: !!objectIndex,
                hasPatterns: !!patterns,
                commonObjects: objectIndex?.commonObjects?.length || 0
            });

            res.json({
                success: true,
                data: { objectIndex, patterns }
            });

        } catch (error) {
            console.error('Failed to get cross-org patterns:', error);
            res.status(500).json({
                success: false,
                error: error.message || 'Failed to get patterns'
            });
        }
    }));

    // ========================================================================
    // Comparison Functions (inside export to access orchestrator)
    // ========================================================================

    /**
     * Compare schema (objects and fields) between two orgs using CrossOrgIndexCache
     */
    async function compareSchema(orgIds, orgA, orgB, customerId) {
        console.log(`=== SCHEMA COMPARISON START ===`);
        const crossOrgCache = await getCrossOrgCache();
        const items = [];

        // Use the cache to get object index - pass requiredOrgs to auto-refresh if missing
        let objectIndex = null;
        if (crossOrgCache && customerId) {
            objectIndex = await crossOrgCache.getObjectIndex(customerId, {
                requiredOrgs: orgIds  // Will refresh cache if any of these orgs are missing
            });
            console.log(`Schema: cache lookup for ${customerId}:`, {
                hasObjectIndex: !!objectIndex,
                objectCount: objectIndex?.objects ? Object.keys(objectIndex.objects).length : 0
            });
        }

        if (objectIndex && objectIndex.objects) {
            // Use cached object index
            for (const [objName, objData] of Object.entries(objectIndex.objects)) {
                const inA = objData.orgs.includes(orgIds[0]);
                const inB = objData.orgs.includes(orgIds[1]);
                const fieldsInA = objData.fieldCount?.[orgIds[0]] || 0;
                const fieldsInB = objData.fieldCount?.[orgIds[1]] || 0;

                let status, orgAValue, orgBValue, driftReason;

                if (inA && inB) {
                    if (fieldsInA === fieldsInB) {
                        status = 'MATCH';
                    } else {
                        status = 'DRIFT';
                        driftReason = fieldsInA > fieldsInB
                            ? `${fieldsInA - fieldsInB} more fields in ${orgA.name}`
                            : `${fieldsInB - fieldsInA} more fields in ${orgB.name}`;
                    }
                    orgAValue = `${fieldsInA} fields`;
                    orgBValue = `${fieldsInB} fields`;
                } else if (inA) {
                    status = 'ORG_A_ONLY';
                    orgAValue = `${fieldsInA} fields`;
                    orgBValue = '-';
                } else {
                    status = 'ORG_B_ONLY';
                    orgAValue = '-';
                    orgBValue = `${fieldsInB} fields`;
                }

                items.push({
                    key: objName,
                    category: objData.isCustom ? 'Custom Object' : 'Standard Object',
                    parentKey: objData.isCustom ? 'Custom Objects' : 'Standard Objects',
                    status,
                    orgA: { value: orgAValue },
                    orgB: { value: orgBValue },
                    severity: status === 'DRIFT' ? 'medium' : status !== 'MATCH' ? 'low' : undefined,
                    driftReason
                });
            }

            // Get field comparisons for common objects (limit to avoid huge responses)
            const commonObjects = objectIndex.commonObjects?.slice(0, 10) || [];
            for (const objectName of commonObjects) {
                const fieldComparison = await crossOrgCache.getFieldComparison(customerId, objectName);
                if (fieldComparison) {
                    // Add divergent fields
                    for (const mismatch of (fieldComparison.divergentFields?.typeMismatch || [])) {
                        items.push({
                            key: `${objectName}.${mismatch.field}`,
                            category: 'field',
                            parentKey: objectName,
                            status: 'DRIFT',
                            orgA: { value: mismatch.types?.[orgIds[0]] || '-' },
                            orgB: { value: mismatch.types?.[orgIds[1]] || '-' },
                            severity: 'high',
                            driftReason: 'Type mismatch'
                        });
                    }

                    // Add fields only in one org
                    for (const [orgId, fields] of Object.entries(fieldComparison.divergentFields?.onlyIn || {})) {
                        for (const fieldName of fields) {
                            const isOrgA = orgId === orgIds[0];
                            items.push({
                                key: `${objectName}.${fieldName}`,
                                category: 'field',
                                parentKey: objectName,
                                status: isOrgA ? 'ORG_A_ONLY' : 'ORG_B_ONLY',
                                orgA: { value: isOrgA ? 'Present' : '-' },
                                orgB: { value: isOrgA ? '-' : 'Present' },
                                severity: 'low'
                            });
                        }
                    }
                }
            }
        } else {
            // Fallback to direct DB query if no cache
            const db = orchestrator.db;
            const [objectsA, objectsB] = await Promise.all([
                getOrgObjects(db, orgIds[0]),
                getOrgObjects(db, orgIds[1])
            ]);

            const allObjectNames = new Set([...Object.keys(objectsA), ...Object.keys(objectsB)]);

            for (const objName of allObjectNames) {
                const objA = objectsA[objName];
                const objB = objectsB[objName];

                let status, orgAValue, orgBValue, driftReason;

                if (objA && objB) {
                    status = 'MATCH';
                    orgAValue = objA.label || objName;
                    orgBValue = objB.label || objName;
                } else if (objA) {
                    status = 'ORG_A_ONLY';
                    orgAValue = objA.label || objName;
                    orgBValue = '-';
                } else {
                    status = 'ORG_B_ONLY';
                    orgAValue = '-';
                    orgBValue = objB.label || objName;
                }

                items.push({
                    key: objName,
                    category: 'object',
                    parentKey: 'Objects',
                    status,
                    orgA: { value: orgAValue },
                    orgB: { value: orgBValue },
                    severity: status !== 'MATCH' ? 'low' : undefined,
                    driftReason
                });
            }
        }

        const summary = calculateSummary(items);

        return {
            intentType: 'xorg:schema',
            orgs: { orgA, orgB },
            summary,
            items,
            generatedAt: new Date().toISOString()
        };
    }

    /**
     * Compare automation (flows, triggers, workflows) between two orgs using CrossOrgIndexCache
     */
    async function compareAutomation(orgIds, orgA, orgB, customerId) {
        const db = orchestrator.db;
        const items = [];

        // Query automation directly from both orgs (bypasses potentially stale cache)
        console.log(`Automation comparison - querying both orgs directly: ${orgIds.join(', ')}`);

        // Build automation index directly from DB for both orgs
        const automationIndex = { byObject: {} };

        for (const orgId of orgIds) {
            try {
                // Count flows by trigger object
                const flowsQuery = `
                    FOR f IN org_${orgId}_flows
                        FILTER f.triggerObject != null
                        COLLECT obj = f.triggerObject WITH COUNT INTO cnt
                        RETURN { object: obj, flows: cnt }
                `;
                const flowsCursor = await db.query(flowsQuery);
                const flowsByObject = await flowsCursor.all();

                // Count triggers
                const triggersQuery = `
                    FOR t IN org_${orgId}_apex_triggers
                        FILTER t.objectName != null
                        COLLECT obj = t.objectName WITH COUNT INTO cnt
                        RETURN { object: obj, triggers: cnt }
                `;
                const triggersCursor = await db.query(triggersQuery);
                const triggersByObject = await triggersCursor.all();

                // Count validation rules
                const validationQuery = `
                    FOR v IN org_${orgId}_validation_rules
                        FILTER v.entityDefinitionId != null
                        COLLECT obj = v.entityDefinitionId WITH COUNT INTO cnt
                        RETURN { object: obj, validationRules: cnt }
                `;
                const validationCursor = await db.query(validationQuery);
                const validationByObject = await validationCursor.all();

                // Aggregate by object
                const objects = new Set([
                    ...flowsByObject.map(f => f.object),
                    ...triggersByObject.map(t => t.object),
                    ...validationByObject.map(v => v.object)
                ].filter(Boolean));

                for (const obj of objects) {
                    if (!automationIndex.byObject[obj]) {
                        automationIndex.byObject[obj] = {};
                    }
                    const flows = flowsByObject.find(f => f.object === obj)?.flows || 0;
                    const triggers = triggersByObject.find(t => t.object === obj)?.triggers || 0;
                    const validationRules = validationByObject.find(v => v.object === obj)?.validationRules || 0;
                    automationIndex.byObject[obj][orgId] = { flows, triggers, validationRules };
                }
                console.log(`  ${orgId}: ${objects.size} objects with automations`);
            } catch (error) {
                console.warn(`Error querying automations for ${orgId}:`, error.message);
            }
        }

        if (Object.keys(automationIndex.byObject).length > 0) {
            // Use cached automation index
            for (const [objectName, orgAutomations] of Object.entries(automationIndex.byObject)) {
                const autoA = orgAutomations[orgIds[0]];
                const autoB = orgAutomations[orgIds[1]];

                const totalA = autoA ? (autoA.flows || 0) + (autoA.triggers || 0) + (autoA.validationRules || 0) : 0;
                const totalB = autoB ? (autoB.flows || 0) + (autoB.triggers || 0) + (autoB.validationRules || 0) : 0;

                let status, orgAValue, orgBValue, driftReason;

                // Format automation counts as readable text (e.g., "2 Flows, 4 Triggers")
                const formatAuto = (a) => {
                    if (!a) return '-';
                    const parts = [];
                    if (a.flows) parts.push(`${a.flows} Flow${a.flows > 1 ? 's' : ''}`);
                    if (a.triggers) parts.push(`${a.triggers} Trigger${a.triggers > 1 ? 's' : ''}`);
                    if (a.validationRules) parts.push(`${a.validationRules} Rule${a.validationRules > 1 ? 's' : ''}`);
                    return parts.length > 0 ? parts.join(', ') : 'None';
                };

                if (autoA && autoB) {
                    if (totalA === totalB) {
                        status = 'MATCH';
                    } else {
                        status = 'DRIFT';
                        driftReason = `${Math.abs(totalA - totalB)} automation difference`;
                    }
                    orgAValue = formatAuto(autoA);
                    orgBValue = formatAuto(autoB);
                } else if (autoA) {
                    status = 'ORG_A_ONLY';
                    orgAValue = formatAuto(autoA);
                    orgBValue = '-';
                } else {
                    status = 'ORG_B_ONLY';
                    orgAValue = '-';
                    orgBValue = formatAuto(autoB);
                }

                // Determine if it's a custom or standard object
                const isCustom = objectName.endsWith('__c') || objectName.includes('__');
                items.push({
                    key: objectName,
                    category: isCustom ? 'Custom Object Automation' : 'Standard Object Automation',
                    parentKey: isCustom ? 'Custom Object Automation' : 'Standard Object Automation',
                    status,
                    orgA: { value: orgAValue },
                    orgB: { value: orgBValue },
                    severity: status === 'DRIFT' ? 'medium' : status !== 'MATCH' ? 'low' : undefined,
                    driftReason
                });
            }
        } else {
            // Fallback to direct DB query
            const db = orchestrator.db;
            const [autoA, autoB] = await Promise.all([
                getOrgAutomation(db, orgIds[0]),
                getOrgAutomation(db, orgIds[1])
            ]);

            const allKeys = new Set([...Object.keys(autoA), ...Object.keys(autoB)]);

            for (const key of allKeys) {
                const itemA = autoA[key];
                const itemB = autoB[key];

                let status, orgAValue, orgBValue, driftReason;

                if (itemA && itemB) {
                    const activeA = itemA.active;
                    const activeB = itemB.active;

                    if (activeA === activeB) {
                        status = 'MATCH';
                    } else {
                        status = 'DRIFT';
                        driftReason = 'Active status differs';
                    }
                    orgAValue = activeA ? 'Active' : 'Inactive';
                    orgBValue = activeB ? 'Active' : 'Inactive';
                } else if (itemA) {
                    status = 'ORG_A_ONLY';
                    orgAValue = itemA.active ? 'Active' : 'Inactive';
                    orgBValue = '-';
                } else {
                    status = 'ORG_B_ONLY';
                    orgAValue = '-';
                    orgBValue = itemB.active ? 'Active' : 'Inactive';
                }

                // Group by automation type (Flow, ProcessBuilder, etc.) rather than per-object
                const autoType = (itemA || itemB).type || 'Flow';
                const categoryName = autoType === 'Flow' ? 'Flows' :
                                     autoType === 'ProcessBuilder' ? 'Process Builder' : 'Automations';
                items.push({
                    key,
                    category: categoryName,
                    parentKey: categoryName,
                    status,
                    orgA: { value: orgAValue },
                    orgB: { value: orgBValue },
                    severity: status === 'DRIFT' ? 'medium' : status !== 'MATCH' ? 'low' : undefined,
                    driftReason
                });
            }
        }

        const summary = calculateSummary(items);

        return {
            intentType: 'xorg:automation',
            orgs: { orgA, orgB },
            summary,
            items,
            generatedAt: new Date().toISOString()
        };
    }

    /**
     * Compare permissions (profiles, permission sets) between two orgs
     */
    async function comparePermissions(orgIds, orgA, orgB) {
        const db = orchestrator.db;

        const [permsA, permsB] = await Promise.all([
            getOrgPermissions(db, orgIds[0]),
            getOrgPermissions(db, orgIds[1])
        ]);

        const items = [];
        const allKeys = new Set([...Object.keys(permsA), ...Object.keys(permsB)]);

        for (const key of allKeys) {
            const permA = permsA[key];
            const permB = permsB[key];

            let status, orgAValue, orgBValue, driftReason;

            if (permA && permB) {
                const countA = permA.permissionCount || 0;
                const countB = permB.permissionCount || 0;

                if (countA === countB) {
                    status = 'MATCH';
                    orgAValue = `${countA} permissions`;
                    orgBValue = `${countB} permissions`;
                } else {
                    status = 'DRIFT';
                    orgAValue = `${countA} permissions`;
                    orgBValue = `${countB} permissions`;
                    driftReason = Math.abs(countA - countB) + ' permission difference';
                }
            } else if (permA) {
                status = 'ORG_A_ONLY';
                orgAValue = `${permA.permissionCount || 0} permissions`;
                orgBValue = '-';
            } else {
                status = 'ORG_B_ONLY';
                orgAValue = '-';
                orgBValue = `${permB.permissionCount || 0} permissions`;
            }

            items.push({
                key,
                category: (permA || permB).type || 'permission',
                parentKey: (permA || permB).type === 'Profile' ? 'Profiles' : 'Permission Sets',
                status,
                orgA: { value: orgAValue },
                orgB: { value: orgBValue },
                severity: status === 'DRIFT' ? 'medium' : status !== 'MATCH' ? 'low' : undefined,
                driftReason
            });
        }

        const summary = calculateSummary(items);

        return {
            intentType: 'xorg:permissions',
            orgs: { orgA, orgB },
            summary,
            items,
            generatedAt: new Date().toISOString()
        };
    }

    /**
     * Compare code (Apex Classes, VF Pages, Lightning Components, LWC) between two orgs
     */
    async function compareCode(orgIds, orgA, orgB, customerId) {
        console.log(`=== CODE COMPARISON START ===`);
        const db = orchestrator.db;
        const items = [];

        // Get code metadata from both orgs
        const [codeA, codeB] = await Promise.all([
            getOrgCode(db, orgIds[0]),
            getOrgCode(db, orgIds[1])
        ]);

        console.log(`Code comparison - ${orgA.name}: ${Object.keys(codeA).length} items, ${orgB.name}: ${Object.keys(codeB).length} items`);

        const allKeys = new Set([...Object.keys(codeA), ...Object.keys(codeB)]);

        for (const key of allKeys) {
            const itemA = codeA[key];
            const itemB = codeB[key];

            let status, orgAValue, orgBValue, driftReason;
            const type = (itemA || itemB).type;
            const category = getCategoryForCodeType(type);

            if (itemA && itemB) {
                // Both orgs have this item - check for differences
                const linesA = itemA.lineCount || 0;
                const linesB = itemB.lineCount || 0;
                const apiVersionA = itemA.apiVersion || '';
                const apiVersionB = itemB.apiVersion || '';

                if (linesA === linesB && apiVersionA === apiVersionB) {
                    status = 'MATCH';
                    orgAValue = `${linesA} lines (v${apiVersionA})`;
                    orgBValue = `${linesB} lines (v${apiVersionB})`;
                } else {
                    status = 'DRIFT';
                    orgAValue = `${linesA} lines (v${apiVersionA})`;
                    orgBValue = `${linesB} lines (v${apiVersionB})`;

                    if (linesA !== linesB) {
                        driftReason = `${Math.abs(linesA - linesB)} line difference`;
                    } else if (apiVersionA !== apiVersionB) {
                        driftReason = `API version mismatch: ${apiVersionA} vs ${apiVersionB}`;
                    }
                }
            } else if (itemA) {
                status = 'ORG_A_ONLY';
                orgAValue = `${itemA.lineCount || 0} lines (v${itemA.apiVersion || '?'})`;
                orgBValue = '-';
            } else {
                status = 'ORG_B_ONLY';
                orgAValue = '-';
                orgBValue = `${itemB.lineCount || 0} lines (v${itemB.apiVersion || '?'})`;
            }

            items.push({
                key,
                category,
                parentKey: category,
                status,
                orgA: { value: orgAValue },
                orgB: { value: orgBValue },
                severity: status === 'DRIFT' ? 'medium' : status !== 'MATCH' ? 'low' : undefined,
                driftReason
            });
        }

        const summary = calculateSummary(items);

        return {
            intentType: 'xorg:code',
            orgs: { orgA, orgB },
            summary,
            items,
            generatedAt: new Date().toISOString()
        };
    }

    /**
     * Full comparison - combines all metadata types
     */
    async function compareAll(orgIds, orgA, orgB, customerId) {
        console.log(`=== FULL COMPARISON START ===`);
        const db = orchestrator.db;
        const items = [];

        // Run all comparisons in parallel
        const [schemaData, automationData, permissionsData, codeData, reportsData, otherData] = await Promise.all([
            // Schema (objects + fields)
            compareSchema(orgIds, orgA, orgB, customerId),
            // Automation (flows, triggers, validation rules)
            compareAutomation(orgIds, orgA, orgB, customerId),
            // Permissions (profiles, permission sets)
            comparePermissions(orgIds, orgA, orgB),
            // Code (Apex, VF, Lightning)
            compareCode(orgIds, orgA, orgB, customerId),
            // Reports & Dashboards
            getOrgReportsComparison(db, orgIds, orgA, orgB),
            // Other metadata (custom labels, email templates, etc.)
            getOrgOtherMetadataComparison(db, orgIds, orgA, orgB)
        ]);

        // Combine all items with their original categories
        items.push(...schemaData.items.map(i => ({ ...i, topCategory: 'Schema' })));
        items.push(...automationData.items.map(i => ({ ...i, topCategory: 'Automation' })));
        items.push(...permissionsData.items.map(i => ({ ...i, topCategory: 'Permissions' })));
        items.push(...codeData.items.map(i => ({ ...i, topCategory: 'Code' })));
        items.push(...reportsData.map(i => ({ ...i, topCategory: 'Reports & Dashboards' })));
        items.push(...otherData.map(i => ({ ...i, topCategory: 'Other Metadata' })));

        const summary = calculateSummary(items);

        // Also include category-level summaries
        const categorySummaries = {
            schema: schemaData.summary,
            automation: automationData.summary,
            permissions: permissionsData.summary,
            code: codeData.summary,
            reports: calculateSummary(reportsData),
            other: calculateSummary(otherData)
        };

        return {
            intentType: 'xorg:full',
            orgs: { orgA, orgB },
            summary,
            categorySummaries,
            items,
            generatedAt: new Date().toISOString()
        };
    }

    // ========================================================================
    // Database Query Helpers
    // ========================================================================

    /**
     * Get code metadata (Apex, VF, Lightning) from an org
     * Uses per-org collections: org_{orgId}_apex_classes, org_{orgId}_apex_triggers
     */
    async function getOrgCode(db, orgId) {
        const indexed = {};

        // Query Apex Classes
        try {
            const apexClassCollection = `org_${orgId}_apex_classes`;
            const hasCollection = await db.collection(apexClassCollection).exists();
            if (hasCollection) {
                const query = `
                    FOR v IN @@collection
                        RETURN {
                            name: v.Name || v.name,
                            apiName: v.Name || v.name,
                            type: 'ApexClass',
                            lineCount: v.LengthWithoutComments || v.lengthWithoutComments || 0,
                            apiVersion: v.ApiVersion || v.apiVersion,
                            namespace: v.NamespacePrefix || v.namespacePrefix
                        }
                `;
                const cursor = await db.query(query, { '@collection': apexClassCollection });
                const items = await cursor.all();
                for (const item of items) {
                    const key = item.apiName || item.name;
                    if (key) indexed[key] = item;
                }
            }
        } catch (error) {
            console.warn(`Error fetching apex_classes for ${orgId}:`, error.message);
        }

        // Query Apex Triggers
        try {
            const triggerCollection = `org_${orgId}_apex_triggers`;
            const hasCollection = await db.collection(triggerCollection).exists();
            if (hasCollection) {
                const query = `
                    FOR v IN @@collection
                        RETURN {
                            name: v.Name || v.name,
                            apiName: v.Name || v.name,
                            type: 'ApexTrigger',
                            lineCount: v.LengthWithoutComments || v.lengthWithoutComments || 0,
                            apiVersion: v.ApiVersion || v.apiVersion,
                            namespace: v.NamespacePrefix || v.namespacePrefix
                        }
                `;
                const cursor = await db.query(query, { '@collection': triggerCollection });
                const items = await cursor.all();
                for (const item of items) {
                    const key = item.apiName || item.name;
                    if (key) indexed[key] = item;
                }
            }
        } catch (error) {
            console.warn(`Error fetching apex_triggers for ${orgId}:`, error.message);
        }

        return indexed;
    }

    /**
     * Get reports and dashboards comparison
     * Uses per-org collections: org_{orgId}_dashboards
     */
    async function getOrgReportsComparison(db, orgIds, orgA, orgB) {
        const items = [];

        // Helper to get dashboards from an org
        async function getOrgDashboards(orgId) {
            const result = {};
            try {
                const collection = `org_${orgId}_dashboards`;
                const hasCollection = await db.collection(collection).exists();
                if (hasCollection) {
                    const query = `FOR v IN @@collection RETURN { name: v.DeveloperName || v.name, title: v.Title || v.title }`;
                    const cursor = await db.query(query, { '@collection': collection });
                    const dashboards = await cursor.all();
                    for (const d of dashboards) {
                        if (d.name) result[d.name] = { type: 'Dashboard', ...d };
                    }
                }
            } catch (e) {
                console.warn(`Error fetching dashboards for ${orgId}:`, e.message);
            }
            return result;
        }

        // Get dashboards from both orgs
        const [dashA, dashB] = await Promise.all([
            getOrgDashboards(orgIds[0]),
            getOrgDashboards(orgIds[1])
        ]);

        const allKeys = new Set([...Object.keys(dashA), ...Object.keys(dashB)]);

        for (const key of allKeys) {
            const itemA = dashA[key];
            const itemB = dashB[key];

            let status, orgAValue, orgBValue;

            if (itemA && itemB) {
                status = 'MATCH';
                orgAValue = itemA.title || 'Dashboard';
                orgBValue = itemB.title || 'Dashboard';
            } else if (itemA) {
                status = 'ORG_A_ONLY';
                orgAValue = itemA.title || 'Dashboard';
                orgBValue = '-';
            } else {
                status = 'ORG_B_ONLY';
                orgAValue = '-';
                orgBValue = itemB.title || 'Dashboard';
            }

            items.push({
                key,
                category: 'Dashboard',
                parentKey: 'Dashboards',
                status,
                orgA: { value: orgAValue },
                orgB: { value: orgBValue },
                severity: status !== 'MATCH' ? 'low' : undefined
            });
        }

        return items;
    }

    /**
     * Get other metadata types comparison (custom labels, email templates, etc.)
     * Note: Returns empty for now - these metadata types may not have dedicated collections
     */
    async function getOrgOtherMetadataComparison(db, orgIds, orgA, orgB) {
        // TODO: Add support for other metadata types when their collections are available
        // Currently the main comparisons (Schema, Automation, Code, Permissions) cover most use cases
        return [];
    }

    /**
     * Map code type to readable category
     */
    function getCategoryForCodeType(type) {
        const map = {
            'ApexClass': 'Apex Classes',
            'ApexTrigger': 'Apex Triggers',
            'ApexPage': 'Visualforce Pages',
            'ApexComponent': 'Visualforce Components',
            'AuraDefinitionBundle': 'Aura Components',
            'LightningComponentBundle': 'Lightning Web Components',
            'StaticResource': 'Static Resources'
        };
        return map[type] || type;
    }

    /**
     * Map metadata type to readable category
     */
    function getReadableCategory(type) {
        const map = {
            'CustomLabel': 'Custom Labels',
            'EmailTemplate': 'Email Templates',
            'Letterhead': 'Letterheads',
            'CustomTab': 'Custom Tabs',
            'CustomApplication': 'Apps',
            'FlexiPage': 'Lightning Pages',
            'HomePageLayout': 'Home Page Layouts',
            'QuickAction': 'Quick Actions',
            'CustomMetadata': 'Custom Metadata Types',
            'PlatformEventChannel': 'Platform Events'
        };
        return map[type] || type;
    }

    /**
     * Get objects from an org using per-org collection
     */
    async function getOrgObjects(db, orgId) {
        const indexed = {};
        try {
            const collection = `org_${orgId}_objects`;
            const hasCollection = await db.collection(collection).exists();
            if (hasCollection) {
                const query = `
                    FOR v IN @@collection
                        RETURN {
                            name: v.QualifiedApiName || v.name,
                            apiName: v.QualifiedApiName || v.apiName,
                            label: v.Label || v.label
                        }
                `;
                const cursor = await db.query(query, { '@collection': collection });
                const objects = await cursor.all();
                for (const obj of objects) {
                    const key = obj.apiName || obj.name;
                    if (key) indexed[key] = obj;
                }
            }
        } catch (error) {
            console.error('Error fetching objects:', error.message);
        }
        return indexed;
    }

    /**
     * Get fields from an org using per-org collection
     */
    async function getOrgFields(db, orgId) {
        const grouped = {};
        try {
            const collection = `org_${orgId}_fields`;
            const hasCollection = await db.collection(collection).exists();
            if (hasCollection) {
                const query = `
                    FOR v IN @@collection
                        RETURN {
                            name: v.QualifiedApiName || v.name,
                            apiName: v.QualifiedApiName || v.apiName,
                            objectName: v.EntityDefinition?.QualifiedApiName || v.objectApiName,
                            type: v.DataType || v.type,
                            label: v.Label || v.label
                        }
                `;
                const cursor = await db.query(query, { '@collection': collection });
                const fields = await cursor.all();
                for (const field of fields) {
                    const objName = field.objectName || 'Unknown';
                    if (!grouped[objName]) grouped[objName] = [];
                    grouped[objName].push(field);
                }
            }
        } catch (error) {
            console.error('Error fetching fields:', error.message);
        }
        return grouped;
    }

    /**
     * Get automation from an org using per-org collection (flows)
     */
    async function getOrgAutomation(db, orgId) {
        const indexed = {};
        try {
            const collection = `org_${orgId}_flows`;
            const hasCollection = await db.collection(collection).exists();
            if (hasCollection) {
                const query = `
                    FOR v IN @@collection
                        RETURN {
                            name: v.DeveloperName || v.ApiName || v.name,
                            apiName: v.ApiName || v.DeveloperName || v.apiName,
                            type: v.ProcessType || 'Flow',
                            objectName: v.TriggerObjectOrEvent?.QualifiedApiName || v.objectApiName,
                            active: v.ActiveVersionId != null || v.IsActive == true
                        }
                `;
                const cursor = await db.query(query, { '@collection': collection });
                const items = await cursor.all();
                for (const item of items) {
                    const key = item.apiName || item.name;
                    if (key) indexed[key] = item;
                }
            }
        } catch (error) {
            console.error('Error fetching automation:', error.message);
        }
        return indexed;
    }

    /**
     * Get permissions from an org using per-org collection
     */
    async function getOrgPermissions(db, orgId) {
        const indexed = {};
        try {
            const collection = `org_${orgId}_permissions`;
            const hasCollection = await db.collection(collection).exists();
            if (hasCollection) {
                const query = `
                    FOR v IN @@collection
                        RETURN {
                            name: v.Name || v.name,
                            apiName: v.Name || v.apiName,
                            type: v.IsOwnedByProfile ? 'Profile' : 'PermissionSet',
                            permissionCount: LENGTH(v.FieldPermissions || []) + LENGTH(v.ObjectPermissions || [])
                        }
                `;
                const cursor = await db.query(query, { '@collection': collection });
                const items = await cursor.all();
                for (const item of items) {
                    const key = item.apiName || item.name;
                    if (key) indexed[key] = item;
                }
            }
        } catch (error) {
            console.error('Error fetching permissions:', error.message);
        }
        return indexed;
    }

    function calculateSummary(items) {
        const matchCount = items.filter(i => i.status === 'MATCH').length;
        const driftCount = items.filter(i => i.status === 'DRIFT').length;
        const orgAOnlyCount = items.filter(i => i.status === 'ORG_A_ONLY').length;
        const orgBOnlyCount = items.filter(i => i.status === 'ORG_B_ONLY').length;

        const total = items.length;
        const overlapItems = matchCount + driftCount;
        const overlapPercent = total > 0 ? Math.round((overlapItems / total) * 100) : 0;

        return {
            matchCount,
            driftCount,
            orgAOnlyCount,
            orgBOnlyCount,
            overlapPercent
        };
    }

    return router;
}
