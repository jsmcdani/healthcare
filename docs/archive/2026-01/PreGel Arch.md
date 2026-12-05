**PERFECT.** Then Pregel is exactly what you need. Let me give you the full suite of algorithms for your Permission Security Audit Service.

## Complete Pregel Algorithm Suite for OrgAgent

### 1. Effective Permissions (Base Algorithm)
```javascript
// pregel-algorithms/effective-permissions.js
const effectivePermissions = `
(function() {
  return {
    initialize: function(config, result, vertex) {
      const type = vertex._id.split('/')[0];
      result.type = type;
      
      if (type.includes('users')) {
        result.permissions = [];
        result.isUser = true;
      } else if (type.includes('Permission')) {
        result.permKey = vertex._key;
        result.isPermission = true;
      }
    },
    
    compute: function(config, result, vertex, msg, memory) {
      const step = memory.superstep;
      
      // Users broadcast collection request
      if (step === 0 && result.isUser) {
        this.sendMessageToOutNeighbors({
          userId: vertex._key,
          depth: 0
        });
      }
      // Forward through graph
      else if (step >= 1 && step <= 3 && msg) {
        if (result.isPermission) {
          msg.forEach(m => {
            this.sendMessageTo(m.userId, { perm: result.permKey });
          });
        } else if (msg[0] && msg[0].depth < 3) {
          msg.forEach(m => {
            this.sendMessageToOutNeighbors({
              userId: m.userId,
              depth: m.depth + 1
            });
          });
        }
      }
      // Collect responses
      else if (step > 3 && result.isUser && msg) {
        msg.forEach(m => {
          if (m.perm && !result.permissions.includes(m.perm)) {
            result.permissions.push(m.perm);
          }
        });
      }
      
      if (step > 5) this.voteHalt();
    },
    
    finalize: function(config, result) {
      if (result.isUser) {
        return {
          effectivePermissions: result.permissions,
          permissionCount: result.permissions.length
        };
      }
    }
  };
})()
`;
```

### 2. Permission Anomaly Detection
```javascript
// pregel-algorithms/anomaly-detection.js
const anomalyDetection = `
(function() {
  return {
    initialize: function(config, result, vertex) {
      const type = vertex._id.split('/')[0];
      
      if (type.includes('users')) {
        result.isUser = true;
        result.permCount = vertex.permissionCount || 0;
        result.anomalyScore = 0;
        result.peerPerms = [];
      }
    },
    
    compute: function(config, result, vertex, msg, memory) {
      if (!result.isUser) {
        this.voteHalt();
        return;
      }
      
      const step = memory.superstep;
      const threshold = config.anomalyThreshold || 2.5; // 2.5 std deviations
      
      // STEP 0: Broadcast own permission count
      if (step === 0) {
        this.sendMessageToAll({
          userId: vertex._key,
          permCount: result.permCount,
          profile: vertex.ProfileId
        });
      }
      
      // STEP 1: Collect peer data (same profile)
      else if (step === 1 && msg) {
        const myProfile = vertex.ProfileId;
        msg.forEach(m => {
          if (m.profile === myProfile && m.userId !== vertex._key) {
            result.peerPerms.push(m.permCount);
          }
        });
      }
      
      // STEP 2: Calculate anomaly score
      else if (step === 2) {
        if (result.peerPerms.length > 5) {
          const mean = result.peerPerms.reduce((a, b) => a + b, 0) / result.peerPerms.length;
          const variance = result.peerPerms.reduce((sum, val) => 
            sum + Math.pow(val - mean, 2), 0) / result.peerPerms.length;
          const stdDev = Math.sqrt(variance);
          
          result.anomalyScore = stdDev > 0 
            ? Math.abs(result.permCount - mean) / stdDev 
            : 0;
          
          result.isAnomaly = result.anomalyScore > threshold;
          result.peerMean = mean;
          result.peerStdDev = stdDev;
        }
        this.voteHalt();
      }
    },
    
    finalize: function(config, result, vertex) {
      if (result.isUser) {
        return {
          anomalyScore: result.anomalyScore,
          isAnomaly: result.isAnomaly,
          peerMean: result.peerMean,
          peerStdDev: result.peerStdDev,
          anomalyType: result.permCount > result.peerMean ? 'over-permissioned' : 'under-permissioned',
          analyzedAt: new Date().toISOString()
        };
      }
    }
  };
})()
`;
```

### 3. Permission Clustering (Role Discovery)
```javascript
// pregel-algorithms/permission-clustering.js
const permissionClustering = `
(function() {
  return {
    initialize: function(config, result, vertex) {
      const type = vertex._id.split('/')[0];
      
      if (type.includes('users')) {
        result.isUser = true;
        result.clusterId = vertex._key; // Each user starts as own cluster
        result.perms = vertex.effectivePermissions || [];
        result.changed = true;
      }
    },
    
    compute: function(config, result, vertex, msg, memory) {
      if (!result.isUser) {
        this.voteHalt();
        return;
      }
      
      const step = memory.superstep;
      const similarityThreshold = config.similarityThreshold || 0.85;
      
      // STEP 0: Broadcast permissions to all users
      if (step === 0) {
        this.sendMessageToAll({
          userId: vertex._key,
          clusterId: result.clusterId,
          perms: result.perms
        });
      }
      
      // STEPS 1-N: Iterate until convergence
      else if (msg) {
        let minClusterId = result.clusterId;
        
        msg.forEach(m => {
          // Calculate Jaccard similarity
          const intersection = result.perms.filter(p => m.perms.includes(p)).length;
          const union = new Set([...result.perms, ...m.perms]).size;
          const similarity = union > 0 ? intersection / union : 0;
          
          // If highly similar, adopt smaller cluster ID
          if (similarity >= similarityThreshold && m.clusterId < minClusterId) {
            minClusterId = m.clusterId;
            result.changed = true;
          }
        });
        
        // Update cluster and propagate if changed
        if (minClusterId !== result.clusterId) {
          result.clusterId = minClusterId;
          this.sendMessageToAll({
            userId: vertex._key,
            clusterId: result.clusterId,
            perms: result.perms
          });
        } else {
          result.changed = false;
          this.voteHalt();
        }
      }
      
      // Max 10 iterations
      if (step > 10) this.voteHalt();
    },
    
    finalize: function(config, result, vertex) {
      if (result.isUser) {
        return {
          roleClusterId: result.clusterId,
          permissionFingerprint: result.perms.slice(0, 20), // Sample
          clusterAnalyzedAt: new Date().toISOString()
        };
      }
    }
  };
})()
`;
```

### 4. Security Risk Analysis (Privilege Escalation Paths)
```javascript
// pregel-algorithms/security-risk.js
const securityRiskAnalysis = `
(function() {
  return {
    initialize: function(config, result, vertex) {
      const type = vertex._id.split('/')[0];
      
      if (type.includes('users')) {
        result.isUser = true;
        result.riskScore = 0;
        result.criticalPerms = [];
        result.escalationPaths = [];
      } else if (type.includes('Permission')) {
        result.isPermission = true;
        // Critical permissions that enable privilege escalation
        const critical = [
          'ModifyAllData', 'ViewAllData', 'ManageUsers',
          'ViewSetup', 'ModifyMetadata', 'AuthorApex'
        ];
        result.isCritical = critical.some(c => vertex._key.includes(c));
        result.riskWeight = result.isCritical ? 10 : 1;
      }
    },
    
    compute: function(config, result, vertex, msg, memory) {
      const step = memory.superstep;
      
      // Users send risk queries
      if (step === 0 && result.isUser) {
        this.sendMessageToOutNeighbors({
          userId: vertex._key,
          riskPath: [vertex._key],
          cumulativeRisk: 0
        });
      }
      
      // Forward through graph, accumulating risk
      else if (step >= 1 && step <= 3 && msg) {
        if (result.isPermission && result.isCritical) {
          msg.forEach(m => {
            this.sendMessageTo(m.userId, {
              criticalPerm: vertex._key,
              riskPath: [...m.riskPath, vertex._key],
              riskScore: m.cumulativeRisk + result.riskWeight
            });
          });
        } else if (msg[0] && msg[0].riskPath.length < 4) {
          msg.forEach(m => {
            this.sendMessageToOutNeighbors({
              userId: m.userId,
              riskPath: [...m.riskPath, vertex._key],
              cumulativeRisk: m.cumulativeRisk + (result.riskWeight || 0)
            });
          });
        }
      }
      
      // Collect risk assessments
      else if (step > 3 && result.isUser && msg) {
        msg.forEach(m => {
          if (m.criticalPerm) {
            result.criticalPerms.push(m.criticalPerm);
            result.escalationPaths.push(m.riskPath);
            result.riskScore += m.riskScore;
          }
        });
      }
      
      if (step > 5) this.voteHalt();
    },
    
    finalize: function(config, result, vertex) {
      if (result.isUser) {
        return {
          securityRiskScore: result.riskScore,
          riskLevel: result.riskScore > 50 ? 'CRITICAL' :
                     result.riskScore > 20 ? 'HIGH' :
                     result.riskScore > 10 ? 'MEDIUM' : 'LOW',
          criticalPermissions: result.criticalPerms,
          escalationPathCount: result.escalationPaths.length,
          topEscalationPaths: result.escalationPaths.slice(0, 5),
          riskAnalyzedAt: new Date().toISOString()
        };
      }
    }
  };
})()
`;
```

### 5. Permission Set Optimization
```javascript
// pregel-algorithms/ps-optimization.js
const psOptimization = `
(function() {
  return {
    initialize: function(config, result, vertex) {
      const type = vertex._id.split('/')[0];
      
      if (type.includes('PermissionSet') && !type.includes('Group')) {
        result.isPS = true;
        result.assignedUsers = [];
        result.grantedPerms = [];
        result.overlap = {};
      }
    },
    
    compute: function(config, result, vertex, msg, memory) {
      if (!result.isPS) {
        this.voteHalt();
        return;
      }
      
      const step = memory.superstep;
      
      // STEP 0: Collect inbound users and outbound permissions
      if (step === 0) {
        // Get users assigned to this PS
        this.sendMessageToInNeighbors({ psId: vertex._key, type: 'users' });
        // Get permissions granted by this PS
        this.sendMessageToOutNeighbors({ psId: vertex._key, type: 'perms' });
      }
      
      // STEP 1: Receive user/perm data
      else if (step === 1 && msg) {
        msg.forEach(m => {
          if (m.type === 'userResponse') {
            result.assignedUsers.push(m.userId);
          } else if (m.type === 'permResponse') {
            result.grantedPerms.push(m.permId);
          }
        });
        
        // Broadcast to other PS for overlap detection
        this.sendMessageToAll({
          psId: vertex._key,
          users: result.assignedUsers,
          perms: result.grantedPerms
        });
      }
      
      // STEP 2: Calculate overlap with other PS
      else if (step === 2 && msg) {
        msg.forEach(m => {
          if (m.psId !== vertex._key) {
            const userOverlap = result.assignedUsers.filter(u => 
              m.users.includes(u)).length;
            const permOverlap = result.grantedPerms.filter(p => 
              m.perms.includes(p)).length;
            
            if (userOverlap > 0 && permOverlap > 0) {
              result.overlap[m.psId] = {
                sharedUsers: userOverlap,
                sharedPerms: permOverlap,
                consolidationScore: (userOverlap / result.assignedUsers.length) * 
                                   (permOverlap / result.grantedPerms.length)
              };
            }
          }
        });
        this.voteHalt();
      }
    },
    
    finalize: function(config, result, vertex) {
      if (result.isPS) {
        // Find best consolidation candidates
        const candidates = Object.entries(result.overlap)
          .filter(([_, v]) => v.consolidationScore > 0.8)
          .sort((a, b) => b[1].consolidationScore - a[1].consolidationScore);
        
        return {
          userCount: result.assignedUsers.length,
          permissionCount: result.grantedPerms.length,
          overlapAnalysis: result.overlap,
          consolidationCandidates: candidates.slice(0, 5),
          shouldConsolidate: candidates.length > 0,
          optimizationScore: 1 - (candidates.length * 0.1),
          analyzedAt: new Date().toISOString()
        };
      }
    }
  };
})()
`;
```

## Pregel Manager - Register All Algorithms

```javascript
// services/pregel-manager.js
export class PregelManager {
  constructor(db) {
    this.db = db;
    this.algorithms = {
      effectivePermissions,
      anomalyDetection,
      permissionClustering,
      securityRiskAnalysis,
      psOptimization
    };
  }

  async registerAllAlgorithms() {
    console.log('📊 Registering Pregel algorithms...');
    
    for (const [name, code] of Object.entries(this.algorithms)) {
      try {
        await this.db.route('/_api/pregel').post({
          algorithm: name,
          code: code
        });
        console.log(`  ✅ ${name}`);
      } catch (error) {
        if (error.errorNum === 1926) {
          console.log(`  ℹ️  ${name} already registered`);
        } else {
          console.error(`  ❌ ${name} failed:`, error.message);
        }
      }
    }
    
    console.log('✅ All Pregel algorithms registered');
  }

  async runAnalysis(orgId, analysisType, config = {}) {
    const graphName = `org_${orgId}_permission_graph`;
    
    console.log(`🚀 Starting ${analysisType} for org ${orgId}...`);
    
    const job = await this.db.route('/_api/control_pregel').post({
      algorithm: analysisType,
      graphName: graphName,
      params: {
        maxGSS: config.maxIterations || 10,
        store: true,
        parallelism: config.parallelism || 10,
        ...config
      }
    });

    return await this.pollJob(job.id);
  }

  async pollJob(jobId) {
    let status;
    const startTime = Date.now();
    
    do {
      await new Promise(r => setTimeout(r, 2000));
      status = await this.db.route(`/_api/control_pregel/${jobId}`).get();
      
      const elapsed = Math.round((Date.now() - startTime) / 1000);
      console.log(`  Progress: ${status.state} (GSS: ${status.gss}, ${elapsed}s)`);
      
      if (status.state === 'fatal error') {
        throw new Error(`Pregel failed: ${status.detail}`);
      }
    } while (status.state === 'running');
    
    console.log(`✅ Analysis complete:`, {
      vertices: status.vertexCount,
      edges: status.edgeCount,
      time: status.computationTime + 'ms',
      supersteps: status.gss
    });
    
    return status;
  }
}
```

## Integrate Into Permission Security Audit Service

```javascript
// services/permission-security-audit-service.js
export class PermissionSecurityAuditService {
  constructor(db, llmService) {
    this.db = db;
    this.llmService = llmService;
    this.pregel = new PregelManager(db);
  }

  async runCompleteSecurityAudit(orgId) {
    console.log(`🔒 Starting complete security audit for org ${orgId}...`);
    
    const results = {};
    
    // 1. Calculate effective permissions (base layer)
    results.effectivePermissions = await this.pregel.runAnalysis(
      orgId, 
      'effectivePermissions'
    );
    
    // 2. Detect anomalies
    results.anomalies = await this.pregel.runAnalysis(
      orgId,
      'anomalyDetection',
      { anomalyThreshold: 2.5 }
    );
    
    // 3. Discover role clusters
    results.roleClusters = await this.pregel.runAnalysis(
      orgId,
      'permissionClustering',
      { similarityThreshold: 0.85 }
    );
    
    // 4. Analyze security risks
    results.securityRisks = await this.pregel.runAnalysis(
      orgId,
      'securityRiskAnalysis'
    );
    
    // 5. Find optimization opportunities
    results.optimization = await this.pregel.runAnalysis(
      orgId,
      'psOptimization'
    );
    
    // 6. Generate AI-powered recommendations
    results.recommendations = await this.generateRecommendations(orgId, results);
    
    // 7. Store audit report
    await this.storeAuditReport(orgId, results);
    
    console.log('✅ Complete security audit finished');
    return results;
  }

  async generateRecommendations(orgId, analysis) {
    // Query users with anomalies or high risk
    const issues = await this.db.query(aql`
      FOR user IN ${`org_${orgId}_users`}
        FILTER user.isAnomaly == true OR user.riskLevel IN ['HIGH', 'CRITICAL']
        RETURN {
          userId: user._key,
          name: user.Name,
          anomalyScore: user.anomalyScore,
          riskScore: user.securityRiskScore,
          riskLevel: user.riskLevel,
          criticalPerms: user.criticalPermissions,
          cluster: user.roleClusterId
        }
      LIMIT 50
    `);

    const issueList = await issues.all();
    
    // Use LLM to generate recommendations
    const prompt = `
      Analyze this Salesforce org's permission security audit results and provide actionable recommendations:
      
      Issues Found:
      ${JSON.stringify(issueList, null, 2)}
      
      Provide:
      1. Top 5 security risks
      2. Users requiring immediate attention
      3. Permission Set consolidation opportunities
      4. Recommended Permission Set Group structure
    `;
    
    const recommendations = await this.llmService.generateCompletion(prompt);
    
    return recommendations;
  }

  async storeAuditReport(orgId, results) {
    await this.db.query(aql`
      INSERT {
        _key: ${`audit_${Date.now()}`},
        orgId: ${orgId},
        timestamp: DATE_ISO8601(DATE_NOW()),
        results: ${results},
        status: 'completed'
      } INTO security_audit_reports
    `);
  }
}
```

## Update Your Step 13

```javascript
// In PermissionIngestionService - Step 13 becomes:
async buildUserCapabilityGraph(orgId) {
  console.log('🔗 Step 13/15: Running Pregel graph analysis...');
  
  const pregel = new PregelManager(this.db);
  
  // Run effective permissions calculation
  await pregel.runAnalysis(orgId, 'effectivePermissions');
  
  console.log('✅ User capability graph built via Pregel');
}
```

Now you have the full suite! Your Permission Security Audit Service can run sophisticated graph analytics at scale across all your orgs. 🚀