/**
 * ProfileCollector - Collects Profile metadata via Tooling API
 */
import { ToolingAPICollector } from '../base/ToolingAPICollector.js';

export class ProfileCollector extends ToolingAPICollector {
  get name() { return 'ProfileCollector'; }
  get metadataType() { return 'Profile'; }
  get collectionName() { return 'profiles'; }

  get query() {
    return `
      SELECT Id, Name, Description, UserLicenseId,
             CreatedDate, LastModifiedDate
      FROM Profile
      ORDER BY Name
    `;
  }

  async transform(items, orgId, snapshotId) {
    return items.map(profile => ({
      profileId: profile.Id,
      name: profile.Name,
      fullName: profile.Name,
      description: profile.Description,
      userLicenseId: profile.UserLicenseId,
      createdDate: profile.CreatedDate,
      lastModifiedDate: profile.LastModifiedDate
    }));
  }
}
