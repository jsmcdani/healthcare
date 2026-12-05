# Permission Security Audit Service - Complete System Specification

## **Purpose**
Transform a Salesforce org from a profile-based security model to a modern Permission Set Group (PSG) architecture using AI-driven analysis and best practices. The system discovers the current state, analyzes security violations and permission patterns, generates an AI-powered transformation plan, and provides step-by-step implementation guidance including sandbox deployment capabilities.

---

## **Core Philosophy**
1. **Profiles are legacy** - Minimize profile permissions, move everything to Permission Sets
2. **PS Bricks are atomic** - Small, focused permission sets that grant specific capabilities
3. **PSGs are composable** - Stack PS Bricks together to create role-based access
4. **Security first** - Remove toxic permissions, excessive access, metadata exposure
5. **Data-driven design** - Use Jaccard similarity and affinity analysis to find natural groupings

---

## **System Architecture**

### **Technology Stack**
- **ArangoDB Graph Database**: Source of truth for all org data, relationships, analysis results
- **Redis Context Cache**: 5-layer cache architecture, Layer 5 is Haiven-style context cache for permission metadata
- **Claude API**: AI synthesis for transformation plans
- **Cache-First Design**: Query cache first, fall back to graph only when needed

### **Data Flow**
```
Discovery → ArangoDB Graph → Analysis (precompute) → Redis Context Cache → AI → Results
            (raw data)        (relationships)        (aggregated)         (plan)
```

---

## **Phase 1: Discovery & Data Collection**

**Input**: Salesforce org connection

**Process**: 
- Query all profiles, permission sets, permission set groups, users, assignments
- Extract all permissions: object CRUD, FLS, system permissions, app settings
- Build complete permission inventory

**Store in ArangoDB Graph**:
```
Nodes:
- User {id, name, email, profile, isActive}
- Profile {id, name, isStandard, permissions[]}
- PermissionSet {id, name, permissions[]}
- PermissionSetGroup {id, name}
- Permission {id, type, object, field, access}

Edges:
- (User) -[HAS_PROFILE]→ (Profile)
- (User) -[ASSIGNED_PERMSET]→ (PermissionSet)
- (User) -[ASSIGNED_PSG]→ (PermissionSetGroup)
- (Profile) -[GRANTS]→ (Permission)
- (PermissionSet) -[GRANTS]→ (Permission)
- (PermissionSetGroup) -[CONTAINS]→ (PermissionSet)
```

**Output**: Complete graph representation of org permissions

---

## **Phase 2: Analysis (Batch Jobs - PRECOMPUTE)**

### **What to Precompute in ArangoDB Graph**

#### **2A. Security Analysis (Rule-Based)**
Scan for violations:
- **Toxic permissions**: ViewAllData, ModifyAllData, ManageUsers, AuthorInApex, etc.
- **Metadata access**: ModifyMetadata, ManageProfiles, ManagePermissionSets
- **Standard profile usage**: Users still assigned to Salesforce standard profiles
- **Overprivileged users**: Users with admin-level perms who shouldn't have them

**Store as**:
```
SecurityFinding {
  id, 
  type: "ViewAllData",
  severity: "CRITICAL", 
  userIds: [...],
  profileIds: [...],
  description: "23 users have ViewAllData",
  remediation: "Remove from profiles, grant object-specific access"
}
```

#### **2B. Jaccard Similarity Analysis**
Compare users by shared permissions:
- For each user pair, calculate Jaccard coefficient: `|A ∩ B| / |A ∪ B|`
- Keep only significant similarities (score > 0.7)

**Store as edges**:
```
(User1) -[SIMILAR_TO {score: 0.87, sharedPerms: 45, totalPerms: 52}]→ (User2)
```

**Why precompute**: O(n²) comparison on 2000 users = expensive, run once

#### **2C. Permission Affinity Analysis**
Find permissions commonly granted together:
- Which permissions co-occur across profiles/permsets?
- Calculate affinity score for each pair

**Store as edges**:
```
(Permission_A) -[COOCCURS_WITH {count: 450, affinity: 0.92}]→ (Permission_B)
```

**Why precompute**: Identifies natural PS Brick boundaries

#### **2D. User Clustering (Graph Community Detection)**
Run community detection algorithm on Jaccard similarity graph:
- Identify natural user groups (personas/roles)
- Label clusters with common characteristics

**Store as**:
```
Cluster {
  id,
  name: "Sales Rep Pattern",
  userCount: 450,
  avgSimilarity: 0.87,
  topPermissions: [{perm, coverage}]
}

(User) -[IN_CLUSTER]→ (Cluster)
```

**Why precompute**: Graph algorithm, computationally expensive

---

### **What to Store in Redis Context Cache (Layer 5)**

After graph analysis completes, **aggregate and cache**:

```redis
# Key: audit:{orgId}:context
{
  "orgId": "00D...",
  "orgName": "Acme Corp",
  "analysisTimestamp": "2025-10-26T10:00:00Z",
  "version": "1.2",
  
  "summary": {
    "totalUsers": 2000,
    "activeUsers": 1847,
    "totalProfiles": 71,
    "standardProfiles": 15,
    "customProfiles": 56,
    "totalPermSets": 234,
    "totalPSGs": 12
  },
  
  "securityFindings": {
    "critical": [
      {
        "type": "ViewAllData",
        "userCount": 23,
        "profileIds": ["00e...", "00e..."],
        "impact": "Can export all org data"
      },
      {
        "type": "ModifyAllData", 
        "userCount": 5,
        "profileIds": ["00e..."],
        "impact": "Can modify any record"
      }
    ],
    "high": [...],
    "medium": [...],
    "low": [...]
  },
  
  "clusters": [
    {
      "clusterId": "c1",
      "name": "Sales Rep Pattern",
      "userCount": 450,
      "avgSimilarity": 0.87,
      "topPermissions": [
        {"perm": "Account:Read", "coverage": 0.98},
        {"perm": "Contact:Read", "coverage": 0.97},
        {"perm": "Opportunity:CRED", "coverage": 0.95}
      ],
      "sampleUserIds": ["005...", "005..."]
    },
    {
      "clusterId": "c2",
      "name": "Service Agent Pattern",
      "userCount": 320,
      ...
    }
  ],
  
  "affinityGroups": [
    {
      "groupId": "ag1",
      "permissions": ["Account:Read", "Contact:Read", "Opportunity:Read"],
      "cooccurrence": 0.92,
      "userCount": 780,
      "suggestedBrickName": "Sales_Core"
    },
    {
      "groupId": "ag2",
      "permissions": ["Case:CRED", "Case.Priority:Edit", "Case.Status:Edit"],
      "cooccurrence": 0.88,
      "userCount": 320,
      "suggestedBrickName": "Service_CaseManagement"
    }
  ],
  
  "profileDistribution": {
    "Standard User": 450,
    "System Administrator": 12,
    "Custom: Sales Profile": 380,
    "Custom: Service Profile": 320,
    ...
  }
}
```

**TTL**: 24 hours (invalidate on org refresh)

**Why Redis Cache**:
- Fast access (<10ms) for AI context building
- Aggregated summaries (KB not MB)
- Repeated queries hit cache, not graph
- AI doesn't need raw graph data

---

### **What to Compute Dynamically (Query Time)**

**Don't precompute/cache**:
1. **User-specific drill-downs**: "Show all permissions for user X"
   - Query: `MATCH (User {id: X}) -[HAS_*|GRANTS*]→ (Permission)`
   
2. **Filtered views**: "Show critical findings for Sales department only"
   - Query cache + filter on userIds
   
3. **Custom slicing**: "Show clusters with >100 users"
   - Filter cached clusters
   
4. **Real-time permission checks**: "Does user X have permission Y?"
   - Direct graph traversal

**Why dynamic**: 
- User-specific queries are rare
- Filters are cheap on aggregated data
- Keeps cache focused and small

---

## **Phase 3: AI Recommendation Generation**

### **When to Call AI: ONCE After Analysis Completes**

**Input to Claude API** (from Redis Context Cache):

```javascript
const context = await redis.get(`audit:${orgId}:context`);

const aiPrompt = `
You are a Salesforce security architect specializing in permission architecture transformation.

ORGANIZATION CONTEXT:
- Organization: ${context.orgName}
- Total Users: ${context.summary.totalUsers} (${context.summary.activeUsers} active)
- Current Profiles: ${context.summary.totalProfiles} (${context.summary.standardProfiles} standard, ${context.summary.customProfiles} custom)
- Current Permission Sets: ${context.summary.totalPermSets}
- Current PSGs: ${context.summary.totalPSGs}

SECURITY FINDINGS:
Critical (${context.securityFindings.critical.length}):
${context.securityFindings.critical.map(f => `- ${f.type}: ${f.userCount} users - ${f.impact}`).join('\n')}

High (${context.securityFindings.high.length}):
${context.securityFindings.high.map(f => `- ${f.type}: ${f.userCount} users`).join('\n')}

USER PATTERNS (from Jaccard similarity analysis):
${context.clusters.map(c => `
Cluster: ${c.name} (${c.userCount} users, avg similarity: ${c.avgSimilarity})
Top Permissions: ${c.topPermissions.map(p => `${p.perm} (${p.coverage})`).join(', ')}
`).join('\n')}

PERMISSION AFFINITY (natural groupings for PS Bricks):
${context.affinityGroups.map(ag => `
Suggested Brick: ${ag.suggestedBrickName}
Permissions: ${ag.permissions.join(', ')}
Co-occurrence: ${ag.cooccurrence} | Users affected: ${ag.userCount}
`).join('\n')}

BEST PRACTICES:
1. Minimize profile permissions - move to Permission Sets
2. Build atomic PS Bricks (5-15 permissions each, single purpose)
3. Stack PS Bricks into Permission Set Groups for roles
4. Eliminate toxic permissions (ViewAllData, ModifyAllData)
5. Remove standard profile usage
6. Use naming conventions: Brick format "Domain_Function", PSG format "Role_Level"

TEMPLATES AVAILABLE:
${templates.bricks.map(t => `- ${t.name}: ${t.purpose}`).join('\n')}
${templates.psgs.map(t => `- ${t.name}: ${t.purpose}`).join('\n')}

YOUR TASK:
Generate a comprehensive transformation plan to migrate this org from profile-based to PSG-based architecture.

OUTPUT REQUIRED (valid JSON only):
{
  "executiveSummary": "3-5 sentence summary of findings and approach",
  
  "securityFindings": [
    {
      "finding": "Specific security issue",
      "severity": "CRITICAL|HIGH|MEDIUM|LOW",
      "affectedUsers": 23,
      "impact": "Business impact description",
      "remediation": "Specific steps to fix"
    }
  ],
  
  "recommendedBricks": [
    {
      "name": "Domain_Function",
      "purpose": "What this brick grants",
      "permissions": ["Account:Read", "Contact:Read"],
      "affectedUsers": 450,
      "reason": "Why this grouping (affinity score, cluster analysis)",
      "template": "Which template to use (if any)"
    }
  ],
  
  "recommendedPSGs": [
    {
      "name": "Role_Level",
      "description": "Who this PSG is for",
      "bricks": ["Brick1", "Brick2", "Brick3"],
      "replaces": ["Profile names to replace"],
      "affectedUsers": 450,
      "reasoning": "Why these bricks stack together"
    }
  ],
  
  "migrationPlan": {
    "totalDuration": "8-12 weeks",
    "phases": [
      {
        "phase": 1,
        "name": "Security Hardening",
        "duration": "1-2 weeks",
        "risk": "LOW|MEDIUM|HIGH",
        "steps": [
          "Specific action 1",
          "Specific action 2"
        ],
        "validationCriteria": ["How to verify this phase succeeded"]
      }
    ]
  },
  
  "implementationArtifacts": {
    "baseProfile": {
      "name": "Base_User",
      "description": "Minimal profile for all users",
      "permissions": ["Login", "View Setup"]
    },
    "deploymentOrder": ["Step 1", "Step 2"],
    "rollbackPlan": "How to revert if issues arise"
  }
}
`;

const aiResponse = await anthropic.messages.create({
  model: "claude-sonnet-4-20250514",
  max_tokens: 16000,
  messages: [{ role: "user", content: aiPrompt }]
});

// Parse JSON response
const plan = JSON.parse(aiResponse.content[0].text);

// Store in Redis
await redis.set(`audit:${orgId}:plan`, JSON.stringify(plan), 'EX', 86400);
```

**Why ONE AI call**:
- AI needs full context for coherent recommendations
- Cheaper than multiple calls
- Consistent plan across findings/bricks/PSGs
- User can regenerate if unsatisfied

---

## **Phase 4: Present Results to User**

### **UI Dashboard Structure**

```
┌─────────────────────────────────────────────────────────┐
│ EXECUTIVE SUMMARY                                        │
│ ─────────────────────────────────────────────────────── │
│ Current: 71 profiles serving 2,000 users                │
│ Recommended: 23 PS Bricks → 15 PSGs → 1 Base Profile   │
│ Security Issues: 45 findings (12 critical, 18 high)     │
│ Timeline: 8-12 weeks | Risk: Medium                     │
└─────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────┐
│ SECURITY FINDINGS (45)                    [View All]    │
│ ─────────────────────────────────────────────────────── │
│ 🔴 CRITICAL (12)                                        │
│   • ViewAllData: 23 users can export all data           │
│   • ModifyAllData: 5 users can modify any record        │
│   [View Details] [View Remediation]                     │
│                                                          │
│ 🟠 HIGH (18)                                            │
│   • ModifyMetadata: 15 users can change org config      │
│   [View Details]                                         │
└─────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────┐
│ RECOMMENDED ARCHITECTURE                 [View Details] │
│ ─────────────────────────────────────────────────────── │
│ 23 PS Bricks:                                           │
│   • Sales_Core (450 users)                              │
│   • Service_CaseManagement (320 users)                  │
│   • Reports_Sales (450 users)                           │
│   [View All Bricks]                                     │
│                                                          │
│ 15 Permission Set Groups:                               │
│   • Sales_Rep → [Sales_Core, Reports_Sales, ...]        │
│   • Service_Agent → [Service_CaseManagement, ...]       │
│   [View All PSGs] [View Stacking Diagram]              │
└─────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────┐
│ MIGRATION PLAN (4 Phases)               [Export Plan]  │
│ ─────────────────────────────────────────────────────── │
│ Phase 1: Security Hardening (2 weeks, LOW risk)         │
│   ✓ Remove toxic permissions from profiles              │
│   ✓ Create Base_User minimal profile                    │
│   [View Steps] [Generate Apex Scripts]                  │
│                                                          │
│ Phase 2: Build PS Brick Foundation (3 weeks, MED risk)  │
│   • Create 23 PS Bricks                                 │
│   • Test in sandbox                                      │
│   [View Steps] [Deploy to Sandbox]                      │
│                                                          │
│ Phase 3: Create PSGs (2 weeks, MED risk)                │
│ Phase 4: Migrate Users (3 weeks, HIGH risk)             │
│   [View All Phases]                                     │
└─────────────────────────────────────────────────────────┘

┌─────────────────────────────────────────────────────────┐
│ ACTIONS                                                  │
│ ─────────────────────────────────────────────────────── │
│ [Regenerate Plan] [Export to PDF] [Deploy to Sandbox]  │
│ [Schedule Implementation] [Share with Team]             │
└─────────────────────────────────────────────────────────┘
```

### **Detailed Views** (drill-down):

1. **Security Findings Detail**
   - Table: Finding | Severity | Users | Profiles | Remediation
   - Click row → Show affected users, specific fix steps

2. **PS Brick Definitions**
   - Table: Brick | Purpose | Permissions | Users | Affinity Score
   - Click brick → Show full permission list, XML template, affected users

3. **PSG Stacking Diagram**
   - Visual diagram showing bricks stacking into PSGs
   - Interactive: click PSG → highlight constituent bricks

4. **Migration Phase Detail**
   - Phase header with duration/risk
   - Numbered steps with checkboxes
   - Apex/XML code snippets (copy button)
   - Validation criteria

---

## **Phase 5: Implementation (Sandbox Deployment)**

### **Capabilities**

1. **Generate Deployment Artifacts**
   - Permission Set XML for each brick
   - Permission Set Group XML for each PSG
   - Profile XML for Base_User
   - Apex scripts for user assignment

2. **Deploy to Sandbox**
   - Connect to sandbox org
   - Create PS Bricks in order
   - Create PSGs
   - Assign to pilot users
   - Validate permissions

3. **Validation & Testing**
   - Compare before/after permissions for test users
   - Verify no permission loss
   - Check security findings resolved

4. **Rollback Plan**
   - Document current state
   - Provide revert scripts
   - Maintain audit trail

---

## **Value Proposition**

### **Customer Gets**:
1. **Security audit**: All violations ranked by severity
2. **Architecture blueprint**: Exact PS Bricks and PSGs to build
3. **Migration roadmap**: Phase-by-phase implementation plan with timelines
4. **Code templates**: Apex/XML for every artifact
5. **Sandbox deployment**: Automated creation and testing
6. **Implementation guide**: Step-by-step instructions with validation

### **Why They Care**:
- **Compliance**: Fix violations before audit/SOX review
- **Maintainability**: 15 PSGs easier than 71 profiles
- **Scalability**: New roles = stack bricks, not create profiles
- **Best practices**: AI-designed using Salesforce patterns
- **Time savings**: AI-generated plan, not manual analysis
- **Risk reduction**: Test in sandbox before production
- **Data-driven**: Based on actual usage patterns (Jaccard/affinity)

---

## **Performance Characteristics**

### **ArangoDB Graph**
- **Size**: Millions of nodes/edges
- **Query time**: <100ms for traversals
- **Use**: Raw data, graph algorithms, user drill-downs

### **Redis Context Cache (Layer 5)**
- **Size**: KB to low MB per org (highly aggregated)
- **Query time**: <10ms
- **TTL**: 24 hours
- **Use**: AI context, dashboard summary, repeated queries

### **AI Generation**
- **Context size**: 10-50K tokens
- **Response time**: 30-60 seconds
- **Cost**: ~$0.10-0.50 per analysis
- **Frequency**: Once per analysis run (user can regenerate)

---

## **System Boundaries**

### **In Scope**:
- Discovery of all permission data from Salesforce
- Security violation detection (rule-based)
- Jaccard similarity analysis (user clustering)
- Permission affinity analysis (brick identification)
- AI-powered transformation plan generation
- UI for viewing findings and recommendations
- Sandbox deployment of recommended architecture
- Step-by-step migration guidance

### **Out of Scope**:
- Production deployment automation (user controls that)
- Real-time permission monitoring (this is point-in-time analysis)
- User training/change management
- Custom permission logic beyond standard Salesforce

### **Existing Infrastructure** (already built, don't reimplement):
- 5-layer cache architecture
- User/business/contacts caching
- ArangoDB graph database
- Redis cache layers 1-4
- Salesforce API connectivity

---

## **Key Design Principles**

1. **Cache-first architecture**: Query Redis first, fallback to graph
2. **Precompute expensive operations**: Jaccard, affinity, clustering
3. **Aggregate for AI**: Send summaries, not raw data
4. **One AI call per analysis**: Full context for coherent plan
5. **Store everything in graph**: Single source of truth
6. **Layer 5 cache for speed**: AI-ready summaries in Redis
7. **User controls deployment**: System recommends, user decides

---

**This is the complete specification. Claude Code should implement this architecture, respecting the precompute/cache/dynamic boundaries and the single AI call pattern.**