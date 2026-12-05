/**
 * Modular Metadata Ingestion System
 *
 * Features:
 * - Config-driven collector enable/disable
 * - Parallel execution of same-priority collectors
 * - Pass-based organization (pass1, pass2, pass3)
 * - Runtime enable/disable via orchestrator
 *
 * CRITICAL: All data stored to org_{orgId}_* collections (NOT metadata_*)
 */

// Main orchestrator
export { MetadataIngestionOrchestrator } from './MetadataIngestionOrchestrator.js';

// Registry
export { CollectorRegistry } from './utils/CollectorRegistry.js';

// Base collectors
export { BaseCollector } from './collectors/base/BaseCollector.js';
export { ToolingAPICollector } from './collectors/base/ToolingAPICollector.js';
export { MetadataAPICollector } from './collectors/base/MetadataAPICollector.js';
export { FolderBasedCollector } from './collectors/base/FolderBasedCollector.js';
export { GenericMetadataCollector } from './collectors/base/GenericMetadataCollector.js';

// Code collectors
export { ApexClassCollector } from './collectors/code/ApexClassCollector.js';
export { ApexTriggerCollector } from './collectors/code/ApexTriggerCollector.js';
export { ValidationRuleCollector } from './collectors/code/ValidationRuleCollector.js';

// Automation collectors
export { FlowCollector } from './collectors/automation/FlowCollector.js';

// Security collectors
export { ProfileCollector } from './collectors/security/ProfileCollector.js';
export { PermissionSetCollector } from './collectors/security/PermissionSetCollector.js';
export { UserCollector } from './collectors/security/UserCollector.js';

// UI collectors (Dashboards, Reports, Layouts, Lightning Pages, List Views)
export { DashboardCollector } from './collectors/ui/DashboardCollector.js';
export { ReportCollector } from './collectors/ui/ReportCollector.js';
export { LayoutCollector } from './collectors/ui/LayoutCollector.js';
export { FlexiPageCollector } from './collectors/ui/FlexiPageCollector.js';
export { ListViewCollector } from './collectors/ui/ListViewCollector.js';

// Schema collectors (FieldSets)
export { FieldSetCollector } from './collectors/schema/FieldSetCollector.js';
