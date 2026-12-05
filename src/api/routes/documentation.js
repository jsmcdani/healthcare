/**
 * Documentation API Routes
 *
 * Generate comprehensive org documentation using direct queries.
 * - POST /api/documentation/export - Export to PDF or DOCX file
 * - GET /api/documentation/download/:filename - Download generated file
 * - GET /api/documentation/sections - Get available sections
 */

import express from "express";
import path from "path";
import fs from "fs";
import os from "os";
import { PDFExporter } from "../../services/metadata-documentation/exporters/PDFExporter.js";
import { DocxExporter } from "../../services/metadata-documentation/exporters/DocxExporter.js";
import { MarkdownExporter } from "../../services/metadata-documentation/exporters/MarkdownExporter.js";
import { requirePremium } from "../middleware/premium-gate.js";

export default function documentationRoutes(orchestrator) {
  const router = express.Router();

  // Directory for generated documents
  const EXPORT_DIR = path.join(os.tmpdir(), "servops-docs");

  // Ensure export directory exists
  if (!fs.existsSync(EXPORT_DIR)) {
    fs.mkdirSync(EXPORT_DIR, { recursive: true });
  }

  /**
   * Query data directly from ArangoDB - bypasses recipe system for speed
   */
  async function getDocumentationData(orgId) {
    const db = orchestrator?.arango?.db || orchestrator?.arango;
    if (!db) {
      throw new Error("Database not available");
    }

    // Get org info
    let orgInfo = { name: orgId, id: orgId };
    try {
      if (orchestrator?.orgRegistry) {
        const info = await orchestrator.orgRegistry.getOrgInfo(orgId);
        if (info?.name) {
          orgInfo = { name: info.name, id: orgId, instanceUrl: info.instanceUrl };
        }
      }
    } catch (e) {
      console.warn("Could not get org info:", e.message);
    }

    // Helper to run a query safely
    async function safeQuery(aql) {
      try {
        const cursor = await db.query(aql);
        return await cursor.all();
      } catch (e) {
        console.warn("Query failed:", e.message);
        return [];
      }
    }

    // Run all queries in parallel for speed
    const [
      objectCounts,
      fieldCounts,
      topObjectsByFields,
      highCouplingFields,
      flowCounts,
      complexFlows,
      topObjectsByAutomation,
      validationCounts,
      apexCounts,
      largeApexClasses,
      oldApiClasses,
      securityCounts,
      elevatedProfiles,
      allProfiles,
      sensitivePermSets,
      apiEnabledProfiles
    ] = await Promise.all([
      // Object counts
      safeQuery(`
        LET allObjs = (FOR o IN org_${orgId}_objects
          FILTER o.name NOT LIKE '%ChangeEvent'
          FILTER o.name NOT LIKE '%History'
          FILTER o.name NOT LIKE '%Share'
          FILTER o.name NOT LIKE '%Feed'
          RETURN o)
        LET custom = (FOR o IN allObjs FILTER o.isCustom == true RETURN o)
        RETURN { total: LENGTH(allObjs), custom: LENGTH(custom), standard: LENGTH(allObjs) - LENGTH(custom) }
      `),

      // Field counts
      safeQuery(`
        LET allFields = (FOR f IN org_${orgId}_fields
          FILTER f.objectName NOT LIKE '%ChangeEvent'
          FILTER f.objectName NOT LIKE '%History'
          RETURN f)
        LET custom = (FOR f IN allFields FILTER f.isCustom == true RETURN f)
        LET formula = (FOR f IN allFields FILTER f.isFormula == true RETURN f)
        RETURN { total: LENGTH(allFields), custom: LENGTH(custom), formula: LENGTH(formula) }
      `),

      // Top objects by fields
      safeQuery(`
        FOR o IN org_${orgId}_objects
          FILTER o.name NOT LIKE '%ChangeEvent'
          FILTER o.name NOT LIKE '%History'
          LET fieldCount = LENGTH(FOR f IN org_${orgId}_fields FILTER f.objectName == o.name RETURN 1)
          FILTER fieldCount > 50
          SORT fieldCount DESC
          LIMIT 15
          RETURN { name: o.label || o.name, apiName: o.name, isCustom: o.isCustom, fieldCount }
      `),

      // High coupling fields
      safeQuery(`
        FOR target IN (
          FOR e IN org_${orgId}_edges
            COLLECT fieldId = e._to WITH COUNT INTO cnt
            FILTER cnt >= 50
            RETURN { fieldId, cnt }
        )
        FOR f IN org_${orgId}_fields
          FILTER f._id == target.fieldId
          SORT target.cnt DESC
          LIMIT 15
          RETURN {
            name: f.fullName,
            object: f.objectName,
            inboundRefs: target.cnt,
            changeRisk: target.cnt > 500 ? 'Critical' : target.cnt > 100 ? 'High' : 'Medium'
          }
      `),

      // Flow counts
      safeQuery(`
        LET allFlows = (FOR f IN org_${orgId}_flows RETURN f)
        LET active = (FOR f IN allFlows FILTER f.status == 'Active' RETURN f)
        RETURN { total: LENGTH(allFlows), active: LENGTH(active), inactive: LENGTH(allFlows) - LENGTH(active) }
      `),

      // Complex flows
      safeQuery(`
        FOR f IN org_${orgId}_flows
          FILTER f.status == 'Active'
          LET elemCount = LENGTH(f.decisions || []) + LENGTH(f.assignments || []) + LENGTH(f.recordUpdates || []) + LENGTH(f.loops || []) + LENGTH(f.actionCalls || [])
          LET loopCount = LENGTH(f.loops || [])
          FILTER elemCount >= 15 OR loopCount >= 2
          SORT elemCount DESC
          LIMIT 15
          RETURN {
            name: f.fullName || f.name,
            processType: f.processType,
            elements: elemCount,
            loops: loopCount,
            complexity: elemCount > 30 ? 'Very High' : elemCount > 20 ? 'High' : 'Medium'
          }
      `),

      // Top objects by automation
      safeQuery(`
        FOR f IN org_${orgId}_flows
          FILTER f.status == 'Active'
          FILTER f.start.object != null
          COLLECT obj = f.start.object WITH COUNT INTO flowCount
          SORT flowCount DESC
          LIMIT 10
          RETURN { object: obj, flows: flowCount }
      `),

      // Validation counts
      safeQuery(`
        LET allRules = (FOR v IN org_${orgId}_validation_rules RETURN v)
        LET active = (FOR v IN allRules FILTER v.active == true RETURN v)
        RETURN { total: LENGTH(allRules), active: LENGTH(active) }
      `),

      // Apex counts
      safeQuery(`
        LET classes = (FOR c IN org_${orgId}_apex_classes RETURN c)
        LET triggers = (FOR t IN org_${orgId}_apex_triggers RETURN t)
        LET testClasses = (FOR c IN classes FILTER CONTAINS(LOWER(c.name), 'test') RETURN c)
        RETURN {
          classes: LENGTH(classes),
          triggers: LENGTH(triggers),
          testClasses: LENGTH(testClasses),
          productionClasses: LENGTH(classes) - LENGTH(testClasses)
        }
      `),

      // Large apex classes
      safeQuery(`
        FOR c IN org_${orgId}_apex_classes
          LET lineCount = c.lineCount || 0
          FILTER lineCount > 500
          SORT lineCount DESC
          LIMIT 15
          RETURN { name: c.name, lineCount, methodCount: c.methodCount || 0, apiVersion: c.apiVersion }
      `),

      // Old API classes
      safeQuery(`
        FOR c IN org_${orgId}_apex_classes
          FILTER TO_NUMBER(c.apiVersion) < 50
          SORT c.apiVersion ASC
          LIMIT 15
          RETURN { name: c.name, apiVersion: c.apiVersion, lineCount: c.lineCount || 0 }
      `),

      // Security counts - using capitalized field names
      safeQuery(`
        LET profiles = (FOR p IN org_${orgId}_profiles RETURN p)
        LET permSets = (FOR ps IN org_${orgId}_permission_sets RETURN ps)
        LET elevated = (
          FOR p IN profiles
            FILTER p.PermissionsModifyAllData == true OR p.PermissionsViewAllData == true
            RETURN p
        )
        RETURN { profiles: LENGTH(profiles), permissionSets: LENGTH(permSets), elevatedProfiles: LENGTH(elevated) }
      `),

      // Elevated profiles (Modify All / View All)
      safeQuery(`
        FOR p IN org_${orgId}_profiles
          FILTER p.PermissionsModifyAllData == true OR p.PermissionsViewAllData == true
          RETURN {
            name: p.Name,
            modifyAll: p.PermissionsModifyAllData == true,
            viewAll: p.PermissionsViewAllData == true
          }
      `),

      // All profiles with key permissions
      safeQuery(`
        FOR p IN org_${orgId}_profiles
          SORT p.Name ASC
          LIMIT 30
          RETURN {
            name: p.Name,
            license: p.UserLicense,
            custom: p.custom == true,
            modifyAll: p.PermissionsModifyAllData == true,
            viewAll: p.PermissionsViewAllData == true,
            apiEnabled: p.PermissionsApiEnabled == true,
            authorApex: p.PermissionsAuthorApex == true,
            manageUsers: p.PermissionsManageUsers == true,
            viewSetup: p.PermissionsViewSetup == true
          }
      `),

      // Permission sets with key permissions
      safeQuery(`
        FOR ps IN org_${orgId}_permission_sets
          FILTER ps.PermissionsModifyAllData == true
             OR ps.PermissionsViewAllData == true
             OR ps.PermissionsAuthorApex == true
             OR ps.PermissionsManageUsers == true
          SORT ps.Label ASC
          LIMIT 20
          RETURN {
            name: ps.Label || ps.Name,
            modifyAll: ps.PermissionsModifyAllData == true,
            viewAll: ps.PermissionsViewAllData == true,
            authorApex: ps.PermissionsAuthorApex == true,
            manageUsers: ps.PermissionsManageUsers == true,
            isCustom: ps.IsCustom == true
          }
      `),

      // Profiles with API access
      safeQuery(`
        FOR p IN org_${orgId}_profiles
          FILTER p.PermissionsApiEnabled == true
          SORT p.Name ASC
          RETURN {
            name: p.Name,
            license: p.UserLicense
          }
      `)
    ]);

    // Build document data structure
    const obj = objectCounts[0] || { total: 0, custom: 0 };
    const fld = fieldCounts[0] || { total: 0, custom: 0, formula: 0 };
    const flw = flowCounts[0] || { total: 0, active: 0 };
    const val = validationCounts[0] || { total: 0, active: 0 };
    const apx = apexCounts[0] || { classes: 0, triggers: 0, testClasses: 0, productionClasses: 0 };
    const sec = securityCounts[0] || { profiles: 0, permissionSets: 0, elevatedProfiles: 0 };

    // Generate executive summary text from the data
    const summaryParts = [];
    summaryParts.push(`This Salesforce org contains ${obj.total.toLocaleString()} objects (${obj.custom} custom) with ${fld.custom.toLocaleString()} custom fields across the data model.`);

    if (flw.active > 0) {
      summaryParts.push(`Automation includes ${flw.active} active flows and ${val.active} validation rules.`);
    }

    if (complexFlows.length > 0) {
      summaryParts.push(`${complexFlows.length} flows exceed complexity thresholds (15+ elements or 2+ loops) and may require review.`);
    }

    if (apx.classes > 0) {
      summaryParts.push(`The codebase includes ${apx.classes} Apex classes (${apx.productionClasses} production, ${apx.testClasses} test) and ${apx.triggers} triggers.`);
    }

    if (largeApexClasses.length > 0) {
      summaryParts.push(`${largeApexClasses.length} Apex classes exceed 500 lines of code and may benefit from refactoring.`);
    }

    if (oldApiClasses.length > 0) {
      summaryParts.push(`${oldApiClasses.length} classes are on API versions below 50 and should be upgraded.`);
    }

    if (sec.elevatedProfiles > 0) {
      summaryParts.push(`Security: ${sec.elevatedProfiles} profiles have elevated data access (Modify All Data or View All Data permissions).`);
    } else {
      summaryParts.push(`Security: No profiles with elevated data access were found.`);
    }

    if (highCouplingFields.length > 0) {
      summaryParts.push(`${highCouplingFields.length} fields have high coupling (50+ references) representing change risk hotspots.`);
    }

    const executiveSummaryText = summaryParts.join(' ');

    // Generate key findings list
    const keyFindings = [];
    if (obj.custom > 100) keyFindings.push(`Large custom object footprint: ${obj.custom} custom objects`);
    if (complexFlows.length > 5) keyFindings.push(`${complexFlows.length} complex flows requiring maintenance attention`);
    if (largeApexClasses.length > 0) keyFindings.push(`${largeApexClasses.length} large Apex classes (>500 LOC)`);
    if (oldApiClasses.length > 0) keyFindings.push(`${oldApiClasses.length} classes on outdated API versions`);
    if (sec.elevatedProfiles > 3) keyFindings.push(`${sec.elevatedProfiles} profiles with elevated permissions - review recommended`);
    if (highCouplingFields.length > 5) keyFindings.push(`${highCouplingFields.length} high-coupling fields - changes require impact analysis`);

    return {
      orgId,
      orgInfo,
      generatedAt: new Date().toISOString(),
      sections: [
        {
          id: "summary",
          name: "Executive Summary",
          type: "summary",
          metrics: {
            objects: obj.total,
            customObjects: obj.custom,
            fields: fld.total,
            customFields: fld.custom,
            activeFlows: flw.active,
            apexClasses: apx.classes,
            validationRules: val.active,
            profiles: sec.profiles,
            elevatedProfiles: sec.elevatedProfiles
          },
          aiSummary: {
            summary: executiveSummaryText,
            keyFindings: keyFindings.length > 0 ? keyFindings : undefined
          },
          elevatedProfiles: elevatedProfiles  // Include elevated profiles in summary for visibility
        },
        {
          id: "schema",
          name: "Data Model",
          type: "schema",
          metrics: {
            totalObjects: obj.total,
            customObjects: obj.custom,
            totalFields: fld.total,
            customFields: fld.custom,
            formulaFields: fld.formula
          },
          topObjectsByFields: topObjectsByFields,
          highCouplingFields: highCouplingFields
        },
        {
          id: "automation",
          name: "Automation",
          type: "automation",
          metrics: {
            totalFlows: flw.total,
            activeFlows: flw.active,
            validationRules: val.active
          },
          complexFlows: complexFlows,
          topObjectsByAutomation: topObjectsByAutomation
        },
        {
          id: "code",
          name: "Apex Code",
          type: "code",
          metrics: {
            totalClasses: apx.classes,
            productionClasses: apx.productionClasses,
            testClasses: apx.testClasses,
            triggers: apx.triggers
          },
          largeClasses: largeApexClasses,
          oldApiClasses: oldApiClasses
        },
        {
          id: "security",
          name: "Security",
          type: "security",
          metrics: {
            profiles: sec.profiles,
            permissionSets: sec.permissionSets,
            elevatedProfiles: sec.elevatedProfiles,
            apiEnabledProfiles: apiEnabledProfiles.length
          },
          elevatedProfiles: elevatedProfiles,
          allProfiles: allProfiles,
          sensitivePermSets: sensitivePermSets,
          apiEnabledProfiles: apiEnabledProfiles
        }
      ]
    };
  }

  /**
   * POST /api/documentation/export
   * Export documentation to PDF or DOCX
   * PREMIUM FEATURE: Requires 'professional' tier or higher
   */
  router.post("/export", requirePremium('documentation:export'), async (req, res) => {
    try {
      const { orgId, format, branding, title } = req.body;

      if (!orgId) {
        return res.status(400).json({
          success: false,
          error: "orgId is required",
        });
      }

      if (!format || !["pdf", "docx"].includes(format)) {
        return res.status(400).json({
          success: false,
          error: "format must be 'pdf' or 'docx'",
        });
      }

      console.log(`[DOC EXPORT] Starting ${format} export for org ${orgId}`);

      // Get documentation data directly (no recipe)
      const docData = await getDocumentationData(orgId);

      // Apply title
      if (title) {
        docData.title = title;
      } else {
        docData.title = `${docData.orgInfo?.name || orgId} - Org Documentation`;
      }

      // Apply branding
      if (branding) {
        docData.branding = branding;
      }

      // Generate filename
      const timestamp = Date.now();
      const safeOrgName = (docData.orgInfo?.name || orgId).replace(/[^a-zA-Z0-9]/g, "_");
      const filename = `${safeOrgName}_documentation_${timestamp}.${format}`;
      const filepath = path.join(EXPORT_DIR, filename);

      console.log(`[DOC EXPORT] Generating ${format} file: ${filename}`);

      // Generate the document
      if (format === "pdf") {
        const exporter = new PDFExporter();
        await exporter.export(docData, filepath);
      } else {
        const exporter = new DocxExporter();
        await exporter.export(docData, filepath);
      }

      console.log(`[DOC EXPORT] Export complete: ${filename}`);

      res.json({
        success: true,
        filename,
        downloadUrl: `/api/documentation/download/${filename}`,
        format,
        title: docData.title,
        sectionCount: docData.sections?.length || 0,
        generatedAt: docData.generatedAt,
      });
    } catch (error) {
      console.error("Documentation export error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  /**
   * GET /api/documentation/preview
   * Get lightweight preview stats for the UI (counts only)
   */
  router.get("/preview", async (req, res) => {
    try {
      const { orgId } = req.query;

      if (!orgId) {
        return res.status(400).json({
          success: false,
          error: "orgId query parameter is required",
        });
      }

      const counts = {
        objects: 0,
        fields: 0,
        flows: 0,
        apexClasses: 0,
        validationRules: 0,
        profiles: 0,
        elevatedProfiles: 0,
      };

      if (orchestrator?.arango) {
        const db = orchestrator.arango.db || orchestrator.arango;

        const collections = [
          { key: "objects", col: `org_${orgId}_objects` },
          { key: "fields", col: `org_${orgId}_fields` },
          { key: "flows", col: `org_${orgId}_flows` },
          { key: "apexClasses", col: `org_${orgId}_apex_classes` },
          { key: "validationRules", col: `org_${orgId}_validation_rules` },
          { key: "profiles", col: `org_${orgId}_profiles` },
        ];

        // Get elevated profiles count
        try {
          const elevatedResult = await db.query(`
            FOR p IN org_${orgId}_profiles
              FILTER p.permissionsModifyAllData == true OR p.permissionsViewAllData == true
              COLLECT WITH COUNT INTO cnt
              RETURN cnt
          `);
          const elevatedArr = await elevatedResult.all();
          counts.elevatedProfiles = elevatedArr[0] || 0;
        } catch (e) {
          // Collection might not exist
        }

        await Promise.all(
          collections.map(async ({ key, col }) => {
            try {
              if (await db.collection(col).exists()) {
                const result = await db.collection(col).count();
                counts[key] = result.count || 0;
              }
            } catch (e) {
              // Collection doesn't exist or error - leave as 0
            }
          })
        );
      }

      res.json({
        success: true,
        data: { counts },
      });
    } catch (error) {
      console.error("Documentation preview error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  /**
   * GET /api/documentation/markdown
   * Get documentation as markdown
   */
  router.get("/markdown", async (req, res) => {
    try {
      const { orgId } = req.query;

      if (!orgId) {
        return res.status(400).json({
          success: false,
          error: "orgId query parameter is required",
        });
      }

      // Get documentation data directly
      const docData = await getDocumentationData(orgId);
      docData.title = `${docData.orgInfo?.name || orgId} - Org Documentation`;

      // Generate markdown
      const exporter = new MarkdownExporter();
      const markdown = exporter.generate(docData);

      res.setHeader("Content-Type", "text/markdown");
      res.send(markdown);
    } catch (error) {
      console.error("Documentation markdown error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  /**
   * GET /api/documentation/download/:filename
   * Download a generated document file
   */
  router.get("/download/:filename", async (req, res) => {
    try {
      const { filename } = req.params;

      // Security: only allow alphanumeric, underscore, dash, and period
      if (!/^[a-zA-Z0-9_\-]+\.(pdf|docx)$/.test(filename)) {
        return res.status(400).json({
          success: false,
          error: "Invalid filename",
        });
      }

      const filepath = path.join(EXPORT_DIR, filename);

      if (!fs.existsSync(filepath)) {
        return res.status(404).json({
          success: false,
          error: "File not found",
        });
      }

      // Set content type based on extension
      const ext = path.extname(filename).toLowerCase();
      if (ext === ".pdf") {
        res.setHeader("Content-Type", "application/pdf");
      } else if (ext === ".docx") {
        res.setHeader(
          "Content-Type",
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        );
      }

      res.setHeader("Content-Disposition", `attachment; filename="${filename}"`);

      const fileStream = fs.createReadStream(filepath);
      fileStream.pipe(res);

      // Clean up file after download
      fileStream.on("end", () => {
        setTimeout(() => {
          try {
            fs.unlinkSync(filepath);
          } catch (e) {
            // Ignore cleanup errors
          }
        }, 5000);
      });
    } catch (error) {
      console.error("Documentation download error:", error);
      res.status(500).json({
        success: false,
        error: error.message,
      });
    }
  });

  /**
   * GET /api/documentation/sections
   * Get available documentation sections
   */
  router.get("/sections", (req, res) => {
    res.json({
      success: true,
      sections: [
        {
          id: "summary",
          name: "Executive Summary",
          description: "Org overview with key metrics and security alerts",
        },
      ],
    });
  });

  return router;
}
