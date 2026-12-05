/**
 * UserCollector - Collects User metadata via regular SOQL (not Tooling API)
 *
 * Uses regular SOQL because User object has fields not available in Tooling API
 */
import { BaseCollector } from '../base/BaseCollector.js';

export class UserCollector extends BaseCollector {
  get name() { return 'UserCollector'; }
  get metadataType() { return 'User'; }
  get collectionName() { return 'users'; }

  async collect(orgId, options = {}) {
    const query = `
      SELECT Id, Username, Name, Email, ProfileId, UserRoleId,
             IsActive, LastLoginDate, CreatedDate, LastModifiedDate,
             UserType, FederationIdentifier, ManagerId, Department,
             Division, Title, CompanyName
      FROM User
      WHERE UserType = 'Standard'
      ORDER BY Name
    `;

    // Use integration token for service-level queries
    const result = await this.orchestrator.salesforceService.queryAsIntegration(query, orgId);

    return result?.records || [];
  }

  async transform(items, orgId, snapshotId) {
    return items.map(user => ({
      userId: user.Id,
      username: user.Username,
      fullName: user.Username,
      name: user.Name,
      email: user.Email,
      profileId: user.ProfileId,
      userRoleId: user.UserRoleId,
      isActive: user.IsActive,
      lastLoginDate: user.LastLoginDate,
      userType: user.UserType,
      federationIdentifier: user.FederationIdentifier,
      managerId: user.ManagerId,
      department: user.Department,
      division: user.Division,
      title: user.Title,
      companyName: user.CompanyName,
      createdDate: user.CreatedDate,
      lastModifiedDate: user.LastModifiedDate
    }));
  }
}
