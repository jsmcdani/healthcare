# Permissions You ACTUALLY Need for This App

## **Core Requirements**

For your Permission Security Audit Service, you need data to:
1. **Detect toxic permissions** (security analysis)
2. **Compare users** (Jaccard similarity - need every permission each user has)
3. **Find affinity groups** (which permissions co-occur)
4. **Build PS Bricks** (group related permissions)

---

## **What to Query & Store**

### **1. System Permissions** (Most Important for Security)
These are the single boolean flags on profiles:

**Query from Profile object**:
```apex
SELECT Id, Name, 
  // CRITICAL TOXIC PERMISSIONS
  PermissionsViewAllData,
  PermissionsModifyAllData,
  PermissionsManageUsers,
  PermissionsAuthorApex,
  PermissionsModifyMetadata,
  PermissionsViewEncryptedData,
  PermissionsManageProfiles,
  PermissionsManagePermissionSets,
  
  // HIGH RISK
  PermissionsViewAllUsers,
  PermissionsApiEnabled,
  PermissionsCanUseNewDashboardBuilder,
  PermissionsManageRoles,
  PermissionsManageSharing,
  PermissionsEditHtmlTemplates,
  PermissionsCustomizeApplication,
  PermissionsViewSetup,
  
  // MEDIUM RISK
  PermissionsExportReport,
  PermissionsMassInlineEdit,
  PermissionsManageCases,
  PermissionsTransferAnyEntity,
  PermissionsManageDashboards,
  PermissionsManageReportingSnapshots,
  
  // OTHER USEFUL
  PermissionsEditTask,
  PermissionsEditEvent,
  PermissionsRunReports,
  PermissionsManageCampaigns,
  PermissionsConvertLeads,
  PermissionsMergeContacts,
  PermissionsImportPersonal,
  PermissionsBulkApiHardDelete,
  PermissionsAssignPermissionSets,
  PermissionsManageLoginAccessPolicies
FROM Profile
```

**Also query PermissionSet for the same fields** (users can have these via permission sets too):
```apex
SELECT Id, Name, IsOwnedByProfile, ProfileId,
  PermissionsViewAllData,
  PermissionsModifyAllData,
  // ... (same list as above)
FROM PermissionSet
WHERE IsOwnedByProfile = false  // Don't double-count profile permissions
```

---

### **2. Object Permissions** (Most Important for PS Bricks)
CRUD + View All/Modify All per object:

**Query ObjectPermissions**:
```apex
SELECT Id, ParentId, SobjectType, 
  PermissionsCreate,
  PermissionsRead,
  PermissionsEdit,
  PermissionsDelete,
  PermissionsViewAllRecords,
  PermissionsModifyAllRecords
FROM ObjectPermissions
WHERE ParentId IN (
  SELECT Id FROM PermissionSet 
  WHERE IsOwnedByProfile = true OR IsOwnedByProfile = false
)
```

This gives you per-object CRUD for every Profile and PermissionSet.

---

### **3. Field Permissions** (Important for FLS-based Bricks)
Read/Edit per field:

**Query FieldPermissions**:
```apex
SELECT Id, ParentId, SobjectType, Field,
  PermissionsRead,
  PermissionsEdit
FROM FieldPermissions
WHERE ParentId IN (
  SELECT Id FROM PermissionSet 
  WHERE IsOwnedByProfile = true OR IsOwnedByProfile = false
)
```

**Note**: This can be HUGE (thousands of fields). You might want to:
- Filter to custom fields only: `WHERE Field LIKE '%.%__c'`
- Or only include fields with explicit permissions set (not default)

---

### **4. User Assignments**
Who has which profiles and permission sets:

**Users with Profiles**:
```apex
SELECT Id, Username, ProfileId, IsActive
FROM User
WHERE IsActive = true
```

**Users with Permission Sets**:
```apex
SELECT Id, PermissionSetId, AssigneeId
FROM PermissionSetAssignment
WHERE Assignee.IsActive = true
```

**Users with Permission Set Groups**:
```apex
SELECT Id, PermissionSetGroupId, AssigneeId
FROM PermissionSetAssignment
WHERE PermissionSetGroupId != null
  AND Assignee.IsActive = true
```

---

### **5. Permission Set Group Structure** (if they exist)
```apex
SELECT Id, DeveloperName, MasterLabel
FROM PermissionSetGroup

SELECT Id, PermissionSetGroupId, PermissionSetId
FROM PermissionSetGroupComponent
```

---

## **What You DON'T Need**

Skip these (not relevant for your use case):

❌ **Tab Settings** - UI visibility, not security
❌ **Page Layouts** - UI configuration, not permission
❌ **Record Type Visibility** - Not a permission grant
❌ **Application Visibility** - Not a security permission
❌ **Login Hours/IP Ranges** - Security policy, not permission
❌ **Apex Class Access** - Too granular for your analysis
❌ **Visualforce Page Access** - Too granular
❌ **Custom Permissions** - Depends, but probably too app-specific

---

## **Data Model in ArangoDB**

### **Nodes**:
```javascript
// User node
{
  _key: "005...",
  type: "User",
  username: "user@example.com",
  profileId: "00e...",
  isActive: true
}

// Profile node
{
  _key: "00e...",
  type: "Profile",
  name: "System Administrator",
  isStandard: true,
  systemPermissions: {
    ViewAllData: true,
    ModifyAllData: true,
    ManageUsers: true,
    // ... all system perms as key-value
  }
}

// PermissionSet node
{
  _key: "0PS...",
  type: "PermissionSet",
  name: "Sales Advanced",
  systemPermissions: {
    ApiEnabled: true,
    // ...
  }
}

// Permission node (for object/field permissions)
{
  _key: "Account:Read",
  type: "Permission",
  category: "Object",
  object: "Account",
  access: "Read"
}

{
  _key: "Account.AnnualRevenue:Edit",
  type: "Permission",
  category: "Field",
  object: "Account",
  field: "AnnualRevenue",
  access: "Edit"
}

{
  _key: "ViewAllData",
  type: "Permission",
  category: "System",
  permission: "ViewAllData"
}
```

### **Edges**:
```javascript
// User has profile
{
  _from: "users/005...",
  _to: "profiles/00e...",
  type: "HAS_PROFILE"
}

// User assigned permission set
{
  _from: "users/005...",
  _to: "permsets/0PS...",
  type: "ASSIGNED_PERMSET"
}

// Profile grants permission
{
  _from: "profiles/00e...",
  _to: "permissions/Account:Read",
  type: "GRANTS"
}

// PermissionSet grants permission
{
  _from: "permsets/0PS...",
  _to: "permissions/Account:Edit",
  type: "GRANTS"
}
```

---

## **Query Strategy for Claude Code**

### **Phase 1: Query Profiles**
```apex
List<Profile> profiles = [
  SELECT Id, Name, 
    PermissionsViewAllData,
    PermissionsModifyAllData,
    PermissionsManageUsers,
    PermissionsAuthorApex,
    PermissionsModifyMetadata,
    PermissionsViewEncryptedData,
    PermissionsManageProfiles,
    PermissionsManagePermissionSets,
    PermissionsViewAllUsers,
    PermissionsApiEnabled,
    PermissionsManageRoles,
    PermissionsManageSharing,
    PermissionsEditHtmlTemplates,
    PermissionsCustomizeApplication,
    PermissionsViewSetup,
    PermissionsExportReport,
    PermissionsMassInlineEdit,
    PermissionsTransferAnyEntity,
    PermissionsManageDashboards,
    PermissionsEditTask,
    PermissionsEditEvent,
    PermissionsRunReports
  FROM Profile
];
```

### **Phase 2: Query Object Permissions**
```apex
List<ObjectPermissions> objPerms = [
  SELECT ParentId, SobjectType,
    PermissionsCreate,
    PermissionsRead,
    PermissionsEdit,
    PermissionsDelete,
    PermissionsViewAllRecords,
    PermissionsModifyAllRecords
  FROM ObjectPermissions
];
```

### **Phase 3: Query Field Permissions** (optional - can be huge)
```apex
List<FieldPermissions> fieldPerms = [
  SELECT ParentId, SobjectType, Field,
    PermissionsRead,
    PermissionsEdit
  FROM FieldPermissions
  WHERE Field LIKE '%.%__c'  // Custom fields only
];
```

### **Phase 4: Query Users & Assignments**
```apex
List<User> users = [
  SELECT Id, Username, ProfileId, IsActive
  FROM User
  WHERE IsActive = true
];

List<PermissionSetAssignment> assignments = [
  SELECT AssigneeId, PermissionSetId, PermissionSetGroupId
  FROM PermissionSetAssignment
  WHERE Assignee.IsActive = true
];
```

---

## **For Jaccard Analysis - Build Permission Matrix**

For each user, you need their **complete permission set**:

```javascript
// User 005xxx has:
userPermissions = {
  // From profile system permissions
  systemPerms: ["ViewAllData", "ApiEnabled", ...],
  
  // From profile + permsets object permissions
  objectPerms: ["Account:Read", "Account:Edit", "Contact:Read", ...],
  
  // From profile + permsets field permissions
  fieldPerms: ["Account.AnnualRevenue:Read", "Contact.Email:Edit", ...]
}

// Flatten into single array for Jaccard
allPerms = [...systemPerms, ...objectPerms, ...fieldPerms]

// Store in graph
(User) -[HAS_PERMISSION]→ (Permission) for each
```

Then Jaccard between two users = intersection / union of their permission arrays.

---

## **Tell Claude Code This**

"For the Permission Security Audit Service, query ONLY these from Salesforce:

1. **Profile object**: Get ~20-25 system permission fields (PermissionsViewAllData, PermissionsModifyAllData, etc.) - the boolean flags
2. **ObjectPermissions**: Get all CRUD + ViewAll/ModifyAll for all profiles and permission sets
3. **FieldPermissions**: Get Read/Edit for custom fields (optional, can skip if too large)
4. **User**: Get Id, Username, ProfileId, IsActive
5. **PermissionSetAssignment**: Get who's assigned what

Store in ArangoDB as:
- User nodes
- Profile/PermissionSet nodes (with system permissions as properties)
- Permission nodes (one per unique permission like 'Account:Read')
- Edges: User→Profile, User→PermSet, Profile→Permission, PermSet→Permission

For Jaccard analysis, build each user's complete permission array by traversing:
(User) -[HAS_PROFILE]→ (Profile) -[GRANTS]→ (Permission)
(User) -[ASSIGNED_PERMSET]→ (PermSet) -[GRANTS]→ (Permission)

DO NOT query: tabs, page layouts, record types, login hours, app visibility, Apex classes, VF pages."

**That's it. Does that make sense?**