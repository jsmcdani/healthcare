/**
 * Base class for Reports and Dashboards that require folder iteration.
 * Salesforce Metadata API requires folder parameter for these types.
 */
import { MetadataAPICollector } from './MetadataAPICollector.js';

export class FolderBasedCollector extends MetadataAPICollector {
  get folderType() {
    throw new Error('Must define folderType (e.g., ReportFolder)');
  }

  get unfiledFolder() {
    return 'unfiled$public';
  }

  /**
   * Collect by iterating through folders
   */
  async collect(orgId, options = {}) {
    const { connection } = await this.orchestrator.salesforceService.getIntegrationToken(orgId);

    // Step 1: List all folders
    const folderList = await connection.metadata.list(
      [{ type: this.folderType }],
      this.apiVersion
    );
    const folders = Array.isArray(folderList) ? folderList : (folderList ? [folderList] : []);

    this.logger.info(`[${this.name}] Found ${folders.length} folders`);

    // Step 2: List items in each folder (sequential to avoid rate limits)
    const allItems = [];
    for (const folder of folders) {
      try {
        const items = await connection.metadata.list(
          [{ type: this.metadataType, folder: folder.fullName }],
          this.apiVersion
        );
        const folderItems = Array.isArray(items) ? items : (items ? [items] : []);
        allItems.push(...folderItems);
      } catch (error) {
        this.logger.debug(`[${this.name}] Folder ${folder.fullName} failed:`, error.message);
      }
    }

    // Step 3: Check unfiled items
    try {
      const unfiled = await connection.metadata.list(
        [{ type: this.metadataType, folder: this.unfiledFolder }],
        this.apiVersion
      );
      const unfiledItems = Array.isArray(unfiled) ? unfiled : (unfiled ? [unfiled] : []);
      allItems.push(...unfiledItems);
    } catch (e) {
      // Unfiled folder may not exist - that's OK
    }

    this.logger.info(`[${this.name}] Found ${allItems.length} items across ${folders.length} folders`);

    if (allItems.length === 0) return [];

    // Step 4: Read full metadata in batches
    const fullNames = allItems.map(i => i.fullName);
    return await this.batchRead(connection, fullNames);
  }
}
