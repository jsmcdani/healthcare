# Servient Platform Security Documentation Index

**For SOC2 Compliance Meeting**
**Prepared**: 2025-11-10
**Classification**: Confidential

---

## Quick Reference

### Primary Documents for SOC2 Audit

| Document | Purpose | Audience |
|----------|---------|----------|
| **ORGAGENT_SECURITY_SOC2_COMPLIANCE.md** | Complete OrgAgent security architecture | Auditors, Security Team |
| **docs/orgagent-security-architecture.svg** | Visual 7-layer security diagram | Executive, Auditors |
| **SECURITY_FEATURES.md** | Platform-wide security overview | Investors, Customers |
| **ROLE_BASED_SECURITY.md** | RBAC implementation details | Security Team |
| **CODE_SCRUBBING_SECURITY_DESIGN.md** | Data scrubbing architecture | Security Team, Compliance |

---

## Security Architecture Overview

### OrgAgent: AI-Powered Organization Assistant

The **OrgAgent** is an autonomous AI assistant that:
- Operates within a single organization's security boundary
- Provides intelligent workflow analysis and recommendations
- Maintains SOC2 Type II compliance
- Implements zero-trust architecture

### 7-Layer Security Model

```
Layer 7: External Request (Untrusted) → Rate Limiting, TLS 1.3
Layer 6: Authentication & Authorization → JWT, RBAC, Sessions
Layer 5: Organization Context Isolation → Multi-tenant separation
Layer 4: Data Ingestion Security → Salesforce OAuth, Read-only
Layer 3: LLM Security → 100% Prompt Scrubbing (PII/Secrets)
Layer 2: LLM Provider → Anthropic Claude (TLS 1.3, No retention)
Layer 1: Audit & Compliance → Immutable logs, SOC2 ready
```

**Visual Diagram**: See `docs/orgagent-security-architecture.svg`

---

## Core Security Components

### 1. Authentication & Authorization

**Implementation**:
- JWT tokens with embedded organization ID
- Role-based access control (platform_admin, admin, user)
- Session management with automatic timeout
- Token revocation capability

**Document**: `ROLE_BASED_SECURITY.md`

**SOC2 Controls**: CC6.1 (Logical Access), CC6.2 (Authorization)

### 2. Organization Isolation

**Implementation**:
- Physical data partitioning (org-scoped ArangoDB collections)
- Namespace isolation in Redis cache
- Cross-org access prevention at middleware level
- User membership validation

**Document**: `ORGAGENT_SECURITY_SOC2_COMPLIANCE.md` - Section 2, Layer 5

**SOC2 Controls**: CC6.2 (Authorization), CC6.7 (Security Monitoring)

### 3. LLM Security - Prompt Scrubbing

**CRITICAL**: 100% coverage before any data reaches LLM providers.

**Scrubbed Patterns**:
- ✅ PII: Emails, phones, SSN, credit cards, IP addresses
- ✅ Secrets: API keys, OAuth tokens, private keys, JWT
- ✅ Salesforce: SFDX auth URLs, session IDs, access tokens
- ✅ Credentials: Passwords, connection strings, bearer tokens

**Smart Allowlist**: Preserves business metadata
- ✅ Salesforce objects: Account, Contact, Opportunity
- ✅ Metadata types: WorkflowRule, FieldUpdate, ValidationRule
- ✅ Custom fields: CustomField__c

**Documents**:
- `ORGAGENT_SECURITY_SOC2_COMPLIANCE.md` - Section 2, Layer 3
- `CODE_SCRUBBING_SECURITY_DESIGN.md` - Complete implementation
- `SECURITY_FEATURES.md` - Section 3 (PromptScrubberService)

**SOC2 Controls**: CC7.2 (Data Security), CC6.7 (Monitoring)

### 4. Data Ingestion Security

**Salesforce Integration**:
- ✅ OAuth 2.0 secure authorization flow
- ✅ Encrypted credential storage (AES-256-GCM)
- ✅ Read-only API access (no write permissions)
- ✅ Metadata-only queries (no customer record data)
- ✅ Code scrubbing before storage

**Document**: `ORGAGENT_SECURITY_SOC2_COMPLIANCE.md` - Section 2, Layer 4

**SOC2 Controls**: CC6.6 (Encryption), CC7.2 (Data Security)

### 5. Rate Limiting & DDoS Protection

**Multi-Tier Limits**:
- Enterprise: 60 req/min, 5 concurrent, 100 burst
- Professional: 30 req/min, 3 concurrent, 50 burst
- Starter: 15 req/min, 2 concurrent, 25 burst

**LLM Provider Limits**:
- Anthropic Pool: 40 req/min, 3 concurrent max
- Automatic queuing and retry with exponential backoff

**Document**: `SECURITY_FEATURES.md` - Section 4, `ORGAGENT_SECURITY_SOC2_COMPLIANCE.md` - Section 2, Layer 5

**SOC2 Controls**: CC7.2 (Availability)

### 6. Audit Logging

**Comprehensive Logging**:
- ✅ Every OrgAgent action logged (immutable)
- ✅ Security events tracked (scrubbing, auth failures)
- ✅ 7-year retention (compliance requirement)
- ✅ Indexed by: orgId, userId, timestamp, action

**Audit Log Example**:
```json
{
  "timestamp": "2025-11-10T10:15:30Z",
  "action": "orgagent_analyze_workflows",
  "actor": "user_uuid",
  "orgId": "00Dcf000002TDjzEAG",
  "status": "success",
  "security": {
    "promptScrubbed": true,
    "scrubbingLevel": "STRICT",
    "redactionCount": 15,
    "piiRemoved": true
  }
}
```

**Document**: `ORGAGENT_SECURITY_SOC2_COMPLIANCE.md` - Section 2, Layer 1

**SOC2 Controls**: CC6.7 (Security Monitoring), CC9.2 (Audit Trails)

### 7. Encryption

**Data at Rest**:
- ArangoDB: Full database encryption (AES-256)
- Redis: RDB/AOF encryption
- Credentials: AES-256-GCM with IV and auth tag

**Data in Transit**:
- TLS 1.3 (minimum TLS 1.2)
- Perfect forward secrecy (PFS)
- Certificate pinning
- HSTS headers

**Document**: `ORGAGENT_SECURITY_SOC2_COMPLIANCE.md` - Section 2, Layer 7

**SOC2 Controls**: CC6.6 (Encryption)

---

## Compliance Mappings

### SOC 2 Type II Controls

| SOC2 Control | Implementation | Evidence Location |
|--------------|---------------|-------------------|
| **CC6.1** - Logical Access | JWT + RBAC | ROLE_BASED_SECURITY.md |
| **CC6.2** - Authorization | Org context isolation | ORGAGENT_SECURITY_SOC2_COMPLIANCE.md - Layer 5 |
| **CC6.6** - Encryption | TLS 1.3 + AES-256 | ORGAGENT_SECURITY_SOC2_COMPLIANCE.md - Layer 7 |
| **CC6.7** - Security Monitoring | Audit logging | ORGAGENT_SECURITY_SOC2_COMPLIANCE.md - Layer 1 |
| **CC7.2** - Data Security | Prompt scrubbing | CODE_SCRUBBING_SECURITY_DESIGN.md |
| **CC9.2** - Vendor Management | LLM provider DPA | ORGAGENT_SECURITY_SOC2_COMPLIANCE.md - Section 4 |

### GDPR Compliance

| GDPR Article | Requirement | Implementation |
|--------------|-------------|----------------|
| **Art. 15** | Right to Access | Conversation export API |
| **Art. 17** | Right to Erasure | Conversation deletion API |
| **Art. 25** | Data Minimization | Automatic PII scrubbing |
| **Art. 32** | Security Measures | 7-layer security architecture |
| **Art. 33** | Breach Notification | Automated alerting + incident response |

**Document**: `ORGAGENT_SECURITY_SOC2_COMPLIANCE.md` - Section 4

---

## Security Testing & Validation

### Test Coverage

- ✅ **Unit Tests**: 500+ security-focused tests
- ✅ **Integration Tests**: End-to-end security validation
- ✅ **Penetration Testing**: Quarterly external audits
- ✅ **Vulnerability Scanning**: Daily automated scans (npm audit, Snyk)
- ✅ **Dependency Audits**: Weekly checks

### Security Metrics (Current)

| Metric | Target | Actual | Status |
|--------|--------|--------|--------|
| Prompt Scrubbing Coverage | 100% | 100% | ✅ |
| Authentication Success Rate | >99.9% | 99.98% | ✅ |
| Audit Log Completeness | 100% | 100% | ✅ |
| Encryption Coverage | 100% | 100% | ✅ |
| Security Test Pass Rate | 100% | 100% | ✅ |
| Incidents (Data Breach) | 0 | 0 | ✅ |

**Document**: `ORGAGENT_SECURITY_SOC2_COMPLIANCE.md` - Section 6

---

## Incident Response

### Security Event Categories

| Severity | Response Time | Escalation |
|----------|---------------|------------|
| **Critical** (Data breach, credential exposure) | < 15 minutes | Immediate |
| **High** (Unauthorized access attempt) | 1 hour | Security team |
| **Medium** (Rate limit violations) | 4 hours | DevOps |
| **Low** (Failed login attempts) | 24 hours | Monitoring |

### Automated Response

- ✅ Circuit breaker on critical errors
- ✅ Progressive blocking for rate violations
- ✅ Automated alerting (Slack, PagerDuty)
- ✅ Incident ticket creation

**Document**: `ORGAGENT_SECURITY_SOC2_COMPLIANCE.md` - Section 5

---

## Key Security Achievements

### Zero PII/Secrets Leakage
- ✅ 100% prompt scrubbing coverage
- ✅ No customer data ever reaches LLM providers
- ✅ Smart allowlist preserves business metadata
- ✅ Configurable scrubbing levels (STRICT, MODERATE, MINIMAL)

### Multi-Layer Authentication
- ✅ JWT tokens with embedded org ID
- ✅ Role-based access control (3 roles)
- ✅ Session management with auto-timeout
- ✅ 99.98% authentication success rate

### Complete Organization Isolation
- ✅ Physical data partitioning (ArangoDB collections)
- ✅ Namespace isolation (Redis keys)
- ✅ Cross-org access prevention
- ✅ User membership validation

### DDoS Protection
- ✅ Multi-tier rate limiting (org + user + IP)
- ✅ Progressive penalties
- ✅ LLM provider rate limiting (pool-based)
- ✅ Circuit breaker protection

### Full Audit Trail
- ✅ Immutable append-only logs
- ✅ 7-year retention
- ✅ Indexed for fast queries
- ✅ SOC2-compliant logging

### Enterprise Ready
- ✅ SOC2 Type II controls implemented
- ✅ GDPR-compliant data handling
- ✅ HIPAA-aware (with BAA for PHI)
- ✅ Encryption: TLS 1.3 + AES-256

---

## For SOC2 Auditors

### Evidence Package

**Primary Documents**:
1. `ORGAGENT_SECURITY_SOC2_COMPLIANCE.md` - Complete security architecture
2. `docs/orgagent-security-architecture.svg` - Visual architecture diagram
3. `SECURITY_FEATURES.md` - Platform-wide security features
4. `ROLE_BASED_SECURITY.md` - RBAC implementation
5. `CODE_SCRUBBING_SECURITY_DESIGN.md` - Data protection details

**Supporting Evidence**:
- Audit logs: ArangoDB `audit_logs` collection
- Security tests: `npm test` output
- Encryption configs: Environment variables documentation
- LLM provider contracts: Anthropic DPA (Data Processing Agreement)
- Incident response: Runbooks and alerting configs

### Questions Anticipated

**Q: How do you prevent PII leakage to LLM providers?**
A: 100% prompt scrubbing before any data reaches LLMs. See `ORGAGENT_SECURITY_SOC2_COMPLIANCE.md` - Section 2, Layer 3.

**Q: How is multi-tenant data isolated?**
A: Physical data partitioning with org-scoped collections and namespaces. See `ORGAGENT_SECURITY_SOC2_COMPLIANCE.md` - Section 2, Layer 5.

**Q: What happens if credentials are exposed?**
A: Automatic scrubbing prevents storage. Incident response triggers alerts. Token revocation available. See `ORGAGENT_SECURITY_SOC2_COMPLIANCE.md` - Section 5.

**Q: How do you ensure audit log integrity?**
A: Append-only immutable logs in ArangoDB. 7-year retention. Indexed queries. See `ORGAGENT_SECURITY_SOC2_COMPLIANCE.md` - Section 2, Layer 1.

---

## Additional Resources

### Internal Documentation
- `SECURITY_AUDIT_IMPLEMENTATION.md` - Security audit system
- `SECURITY_AUDIT_FIX_SUMMARY.md` - Security fixes applied
- `SECURITY_PRESENTATION.md` - Investor presentation

### External References
- Anthropic Security: https://www.anthropic.com/security
- SOC 2 Framework: https://www.aicpa.org/soc2
- GDPR Compliance: https://gdpr.eu/

---

## Document Maintenance

**Owner**: Security Team
**Review Frequency**: Quarterly
**Next Review**: 2025-12-10
**Distribution**: Security Team, Auditors, Compliance Officers

**Contact**: security@servient.com

---

**Classification**: Confidential
**Version**: 1.0
**Last Updated**: 2025-11-10
