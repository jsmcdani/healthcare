/**
 * PermissionSetCollector - Collects Permission Set metadata via Tooling API
 */
import { ToolingAPICollector } from '../base/ToolingAPICollector.js';

export class PermissionSetCollector extends ToolingAPICollector {
  get name() { return 'PermissionSetCollector'; }
  get metadataType() { return 'PermissionSet'; }
  get collectionName() { return 'permission_sets'; }

  get query() {
    return `
      SELECT Id, Name, Label, Description, IsOwnedByProfile, ProfileId,
             LicenseId, NamespacePrefix, CreatedDate, LastModifiedDate
      FROM PermissionSet
      WHERE NamespacePrefix = null
      ORDER BY Label
    `;
  }

  async transform(items, orgId, snapshotId) {
    return items.map(ps => ({
      permissionSetId: ps.Id,
      name: ps.Name,
      fullName: ps.Name,
      label: ps.Label,
      description: ps.Description,
      isOwnedByProfile: ps.IsOwnedByProfile,
      profileId: ps.ProfileId,
      licenseId: ps.LicenseId,
      createdDate: ps.CreatedDate,
      lastModifiedDate: ps.LastModifiedDate
    }));
  }
}
